import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveProject } from "../../scripts/neon-usage-monitor.js";

const DB_HOST = "ep-database.us-east-1.aws.neon.tech";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mockNeonApi({ projects, endpointsByProject }) {
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    const pathname = new URL(String(url)).pathname;
    if (pathname.endsWith("/projects")) return jsonResponse({ projects });
    const endpointMatch = pathname.match(/\/projects\/([^/]+)\/endpoints$/);
    if (endpointMatch) {
      const projectId = decodeURIComponent(endpointMatch[1]);
      const hosts = endpointsByProject[projectId] || [];
      return jsonResponse({ endpoints: hosts.map((host) => ({ host })) });
    }
    const detailMatch = pathname.match(/\/projects\/([^/]+)$/);
    if (detailMatch) {
      const projectId = decodeURIComponent(detailMatch[1]);
      const project = projects.find((entry) => entry.id === projectId) || { id: projectId };
      return jsonResponse({ project });
    }
    return jsonResponse({}, 404);
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("neon usage monitor project endpoint validation", () => {
  it("weigert een enkel project met een niet-passend endpoint", async () => {
    mockNeonApi({
      projects: [{ id: "project-single", name: "Single project" }],
      endpointsByProject: {
        "project-single": ["ep-other.us-east-1.aws.neon.tech"],
      },
    });

    const result = await resolveProject("napi_test", "", DB_HOST);

    expect(result.error).toBe("neon_project_mismatch");
    expect(result.payload).toBeUndefined();
  });

  it("weigert een projectenlijst met niet-passende endpoints", async () => {
    mockNeonApi({
      projects: [
        { id: "project-one", name: "Project one" },
        { id: "project-two", name: "Project two" },
      ],
      endpointsByProject: {
        "project-one": ["ep-other-one.us-east-1.aws.neon.tech"],
        "project-two": ["ep-other-two.us-east-1.aws.neon.tech"],
      },
    });

    const result = await resolveProject("napi_test", "", DB_HOST);

    expect(result.error).toBe("neon_project_mismatch");
    expect(result.payload).toBeUndefined();
  });
});
