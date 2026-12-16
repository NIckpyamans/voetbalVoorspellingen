import crypto from "node:crypto";
import { Readable, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import parserStream from "stream-json";
import Assembler from "stream-json/assembler.js";

// Parse dictionary records independently: never construct an unpacked month string.
// Only trusted, checksum-verified private ledger objects enter this reader.
export async function parseStreamingLedger(body, expectedHash, options = {}) {
  const maxBytes = options.maxBytes || 4 * 1024 ** 3;
  const maxRecordBytes = options.maxRecordBytes || 32 * 1024 ** 2;
  // collect:false + onRecord geeft elk record direct aan de caller. Zonder deze
  // stand bouwt de parser per maandshard alsnog de volledige objectgraaf op; dat
  // was de 4 GB-heap-piek van de H2H-backfill.
  const collect = options.collect !== false;
  const onRecord = typeof options.onRecord === "function" ? options.onRecord : null;
  const hash = crypto.createHash("sha256");
  let bytes = 0, depth = 0, field = null, key = null, assembler = null, recordBytes = 0;
  const result = {};
  const dictionaries = new Set(options.dictionaries || ["predictionSnapshots", "predictionSnapshotIndex", "postMatchReviews", "evaluations"]);
  const meter = new Transform({ transform(chunk, encoding, done) {
    bytes += chunk.length;
    if (bytes > maxBytes) return done(new Error("Streaming ledger exceeds total byte budget"));
    hash.update(chunk); done(null, chunk);
  }});
  const sink = new Writable({ objectMode: true, write(token, encoding, done) {
    try {
      const start = token.name === "startObject" || token.name === "startArray";
      const end = token.name === "endObject" || token.name === "endArray";
      if (token.name === "keyValue" && !assembler) {
        if (depth === 1) { field = token.value; if (collect && dictionaries.has(field)) result[field] = {}; }
        else if (depth === 2 && dictionaries.has(field)) key = token.value;
      } else if (!assembler && depth === 2 && dictionaries.has(field) && key !== null && !end) {
        assembler = new Assembler(); recordBytes = 0;
      }
      if (assembler) {
        recordBytes += Buffer.byteLength(String(token.value ?? "")) + 1;
        if (recordBytes > maxRecordBytes) throw new Error("Ledger record exceeds byte budget");
        assembler.consume(token);
        if (assembler.done) {
          const record = assembler.current;
          const recordKey = key;
          assembler = null; key = null;
          if (onRecord) onRecord(field, recordKey, record);
          if (collect) Object.defineProperty(result[field], recordKey, { value: record, enumerable: true, configurable: true, writable: true });
        }
      } else if (collect && depth === 1 && /^(string|number|null|true|false)Value$/.test(token.name)) {
        const scalar = new Assembler(); scalar.consume(token); result[field] = scalar.current;
      }
      if (start) depth += 1;
      if (end) depth -= 1;
      done();
    } catch (error) { done(error); }
  }});
  // Een Readable (bestand op schijf) mag direct door de parser lopen; alleen een
  // Buffer hoeft eerst op de gzip-magic te worden gecontroleerd.
  const streamed = body && typeof body.pipe === "function";
  const source = streamed ? body : Readable.from([body]);
  const streams = [source];
  if (!streamed && body[0] === 0x1f && body[1] === 0x8b) streams.push(createGunzip());
  streams.push(meter, parserStream({ streamKeys: false, streamStrings: false, streamNumbers: false }), sink);
  await pipeline(...streams);
  if (expectedHash && hash.digest("hex") !== expectedHash) throw new Error("R2 monthly ledger checksum mismatch");
  return result;
}

// Preserve the exact JSON structure/hash while gzip receives one record at a time.
export async function encodeStreamingLedger(ledger, options = {}) {
  const hash = crypto.createHash("sha256");
  const chunks = [];
  let bytes = 0;
  function* jsonParts() {
    yield "{";
    let first = true;
    for (const [field, value] of Object.entries(ledger)) {
      if (!first) yield ","; first = false;
      yield JSON.stringify(field) + ":";
      if (value && typeof value === "object" && !Array.isArray(value)) {
        yield "{"; let firstRecord = true;
        for (const [key, record] of Object.entries(value)) {
          if (!firstRecord) yield ","; firstRecord = false;
          yield JSON.stringify(key) + ":" + JSON.stringify(record);
        }
        yield "}";
      } else yield JSON.stringify(value);
    }
    yield "}";
  }
  const meter = new Transform({ transform(chunk, encoding, done) {
    bytes += chunk.length;
    if (options.maxBytes && bytes > options.maxBytes) {
      return done(new Error(`${options.label || "Streaming ledger"} exceeds ${options.maxBytes} byte limit; R2 remains the canonical archive.`));
    }
    hash.update(chunk);
    done(null, chunk);
  } });
  await pipeline(Readable.from(jsonParts()), meter, createGzip({ level: 9 }), new Writable({ write(chunk, encoding, done) { chunks.push(chunk); done(); } }));
  return { body: Buffer.concat(chunks), sha256: hash.digest("hex") };
}

const SCALAR_TOKEN = /^(string|number|null|true|false)Value$/;
const LEDGER_FIELDS = ["version", "generatedAt", "predictionSnapshots", "predictionSnapshotIndex", "postMatchReviews", "evaluations"];

function newerLedgerRecord(left, right) {
  if (!left) return right;
  if (!right) return left;
  const leftTime = Date.parse(left.evaluatedAt || left.createdAt || left.generatedAt || "") || 0;
  const rightTime = Date.parse(right.evaluatedAt || right.createdAt || right.generatedAt || "") || 0;
  return rightTime >= leftTime ? right : left;
}

// Herschrijft één bestaande maandshard zonder de volledige shard-objectgraaf te
// parsen. Elk record wordt afzonderlijk geassembleerd, samengevoegd met de delta en
// direct again als JSON uitgegeven; de index wordt uit de definitieve snapshots
// opnieuw opgebouwd. De invoerhash wordt over de uitgepakte JSON gecontroleerd.
export async function rewriteStreamingLedger(body, options = {}) {
  if (!Buffer.isBuffer(body)) throw new Error("rewriteStreamingLedger expects a Buffer");
  const delta = options.delta || {};
  const expectedHash = options.expectedHash || null;
  const maxRecordBytes = options.maxRecordBytes || 32 * 1024 ** 2;
  const maxBytes = options.maxBytes || 4 * 1024 ** 3;
  const maxOutputBytes = options.maxOutputBytes || maxBytes;
  const defaultVersion = options.version || "v1-immutable-r2-ledger";
  const defaultGeneratedAt = options.generatedAt || new Date().toISOString();
  const onFinalRecord = typeof options.onFinalRecord === "function" ? options.onFinalRecord : null;
  const deltaMaps = new Map();
  for (const field of ["predictionSnapshots", "postMatchReviews", "evaluations"]) {
    const source = delta[field] && typeof delta[field] === "object" ? delta[field] : {};
    deltaMaps.set(field, new Map(Object.entries(source)));
  }

  const seenFields = new Set();
  const indexByMatch = new Map();
  const chunks = [];
  let snapshotCount = 0;
  let version = null;
  let generatedAt = null;
  let topFieldCount = 0;
  let inputBytes = 0;
  let outputBytes = 0;
  const inputHash = crypto.createHash("sha256");
  const outputHash = crypto.createHash("sha256");

  let depth = 0;
  let topField = null;
  let topValueKind = null;
  let currentDictField = null;
  let dictEmitted = false;
  let recordKey = null;
  let assembler = null;
  let recordBytes = 0;
  let skippingIndex = false;
  let transform = null;

  function emit(text) {
    if (text) transform.push(text);
  }
  function writeTopFieldPrefix(field) {
    if (topFieldCount > 0) emit(",");
    emit(`${JSON.stringify(field)}:`);
    topFieldCount += 1;
    seenFields.add(field);
  }
  function writeDictRecord(key, record) {
    if (dictEmitted) emit(",");
    emit(`${JSON.stringify(key)}:${JSON.stringify(record)}`);
    dictEmitted = true;
  }
  function addSnapshotToIndex(key, record) {
    const snapshot = record && typeof record === "object" ? record : null;
    if (!snapshot?.matchId) return;
    const predictionId = String(snapshot.predictionId || key || "");
    if (!predictionId) return;
    addSnapshotToIndexMap(String(snapshot.matchId), predictionId, snapshot.generatedAt);
  }
  function addSnapshotToIndexMap(matchId, predictionId, recordGeneratedAt) {
    if (!indexByMatch.has(matchId)) indexByMatch.set(matchId, new Map());
    const ids = indexByMatch.get(matchId);
    if (!ids.has(predictionId)) ids.set(predictionId, Date.parse(recordGeneratedAt || "") || 0);
  }
  function emitIndexBody() {
    let firstMatch = true;
    for (const [matchId, idsMap] of indexByMatch) {
      if (!firstMatch) emit(",");
      firstMatch = false;
      const ids = [...idsMap.entries()]
        .sort((left, right) => left[1] - right[1] || left[0].localeCompare(right[0]))
        .map(([predictionId]) => predictionId);
      emit(`${JSON.stringify(matchId)}:${JSON.stringify(ids)}`);
    }
  }
  function emitDeltaRecord(field, key, record) {
    if (field === "predictionSnapshots" && !record) return;
    writeDictRecord(key, record);
    if (field === "predictionSnapshots") {
      addSnapshotToIndex(key, record);
      snapshotCount += 1;
    }
    onFinalRecord?.(field, key, record);
  }
  function writeRemainingDelta(field) {
    const remaining = deltaMaps.get(field);
    if (!remaining) return;
    for (const [key, record] of remaining) {
      if (!key) continue;
      emitDeltaRecord(field, key, record);
    }
    remaining.clear();
  }
  function finalizeExistingRecord(record) {
    const field = currentDictField;
    const key = recordKey;
    recordKey = null;
    if (!field || key === null) return;
    const remaining = deltaMaps.get(field);
    let finalRecord = record;
    if (remaining?.has(key)) {
      const incoming = remaining.get(key);
      remaining.delete(key);
      if (field === "predictionSnapshots") {
        // Snapshots zijn immutable: een bestaand record wint van de delta.
        if (!record && incoming) finalRecord = incoming;
      } else {
        finalRecord = newerLedgerRecord(record, incoming);
      }
    }
    if (field === "predictionSnapshots" && !finalRecord) return;
    writeDictRecord(key, finalRecord);
    if (field === "predictionSnapshots") {
      addSnapshotToIndex(key, finalRecord);
      snapshotCount += 1;
    }
    onFinalRecord?.(field, key, finalRecord);
  }
  function emitMissingFields() {
    for (const field of LEDGER_FIELDS) {
      if (seenFields.has(field)) continue;
      writeTopFieldPrefix(field);
      if (field === "version") {
        version = delta.version || defaultVersion;
        emit(JSON.stringify(version));
      } else if (field === "generatedAt") {
        generatedAt = delta.generatedAt || defaultGeneratedAt;
        emit(JSON.stringify(generatedAt));
      } else if (field === "predictionSnapshotIndex") {
        emit("{");
        emitIndexBody();
        emit("}");
      } else {
        emit("{");
        currentDictField = field;
        dictEmitted = false;
        writeRemainingDelta(field);
        emit("}");
        currentDictField = null;
        dictEmitted = false;
      }
      topField = null;
      topValueKind = null;
    }
  }

  function emitValue(field, value) {
    writeTopFieldPrefix(field);
    emit(JSON.stringify(value));
  }

  transform = new Transform({
    writableObjectMode: true,
    transform(token, encoding, done) {
      try {
        const name = token.name;
        const isStart = name === "startObject" || name === "startArray";
        const isEnd = name === "endObject" || name === "endArray";

        if (assembler) {
          recordBytes += Buffer.byteLength(String(token.value ?? "")) + 1;
          if (recordBytes > maxRecordBytes) throw new Error("Ledger record exceeds byte budget");
          assembler.consume(token);
          if (assembler.done) {
            const record = assembler.current;
            assembler = null;
            finalizeExistingRecord(record);
          }
          if (isStart) depth += 1;
          if (isEnd) depth -= 1;
          done();
          return;
        }

        if (skippingIndex) {
          if (name === "endObject" && depth === 2) {
            emitIndexBody();
            emit("}");
            skippingIndex = false;
            topField = null;
            topValueKind = null;
          }
          if (isStart) depth += 1;
          if (isEnd) depth -= 1;
          done();
          return;
        }

        if (depth === 0 && name === "startObject") {
          emit("{");
          depth += 1;
          done();
          return;
        }

        if (depth === 1 && name === "keyValue") {
          topField = token.value;
          topValueKind = null;
          recordKey = null;
          done();
          return;
        }

        if (depth === 1 && topField && topValueKind === null) {
          if (isStart) {
            topValueKind = "object";
            writeTopFieldPrefix(topField);
            emit("{");
            if (topField === "predictionSnapshotIndex") {
              skippingIndex = true;
            } else {
              currentDictField = topField;
              dictEmitted = false;
            }
            depth += 1;
            done();
            return;
          }
          if (SCALAR_TOKEN.test(name)) {
            topValueKind = "scalar";
            const scalar = new Assembler();
            scalar.consume(token);
            if (topField === "version") {
              version = scalar.current || delta.version || defaultVersion;
              emitValue(topField, version);
            } else if (topField === "generatedAt") {
              generatedAt = scalar.current || delta.generatedAt || defaultGeneratedAt;
              emitValue(topField, generatedAt);
            } else {
              emitValue(topField, scalar.current);
            }
            topField = null;
            topValueKind = null;
            done();
            return;
          }
        }

        if (depth === 2 && currentDictField && name === "keyValue" && recordKey === null) {
          recordKey = token.value;
          done();
          return;
        }

        if (depth === 2 && currentDictField && recordKey !== null && !isEnd) {
          assembler = new Assembler();
          recordBytes = Buffer.byteLength(String(token.value ?? "")) + 1;
          if (recordBytes > maxRecordBytes) throw new Error("Ledger record exceeds byte budget");
          assembler.consume(token);
          if (assembler.done) {
            const record = assembler.current;
            assembler = null;
            finalizeExistingRecord(record);
          }
          if (isStart) depth += 1;
          if (isEnd) depth -= 1;
          done();
          return;
        }

        if (name === "endObject" && depth === 2 && currentDictField) {
          writeRemainingDelta(currentDictField);
          emit("}");
          currentDictField = null;
          dictEmitted = false;
          topField = null;
          topValueKind = null;
          depth -= 1;
          done();
          return;
        }

        if (name === "endObject" && depth === 1) {
          emitMissingFields();
          emit("}");
          depth -= 1;
          done();
          return;
        }

        if (isStart) depth += 1;
        if (isEnd) depth -= 1;
        done();
      } catch (error) {
        done(error);
      }
    },
  });

  const inputMeter = new Transform({
    transform(chunk, encoding, done) {
      inputBytes += chunk.length;
      if (inputBytes > maxBytes) return done(new Error("Streaming ledger exceeds total byte budget"));
      inputHash.update(chunk);
      done(null, chunk);
    },
  });
  const outputMeter = new Transform({
    transform(chunk, encoding, done) {
      outputBytes += chunk.length;
      if (outputBytes > maxOutputBytes) {
        return done(new Error(`${options.label || "Streaming ledger"} exceeds ${maxOutputBytes} byte limit; R2 remains the canonical archive.`));
      }
      outputHash.update(chunk);
      done(null, chunk);
    },
  });
  const source = Readable.from([body]);
  const streams = [source];
  if (body[0] === 0x1f && body[1] === 0x8b) streams.push(createGunzip());
  streams.push(
    inputMeter,
    parserStream({ streamKeys: false, streamStrings: false, streamNumbers: false }),
    transform,
    outputMeter,
    createGzip({ level: 9 }),
    new Writable({
      write(chunk, encoding, done) {
        chunks.push(chunk);
        done();
      },
    }),
  );
  await pipeline(...streams);
  if (expectedHash && inputHash.digest("hex") !== expectedHash) {
    throw new Error("R2 monthly ledger checksum mismatch");
  }
  return {
    body: Buffer.concat(chunks),
    sha256: outputHash.digest("hex"),
    snapshots: snapshotCount,
    version: version || delta.version || defaultVersion,
    generatedAt: generatedAt || delta.generatedAt || defaultGeneratedAt,
  };
}
