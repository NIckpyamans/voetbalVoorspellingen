
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { installConsoleErrorBudget } from './shared/consoleBudget';

function loadCloudflareWebAnalytics(): void {
  const token = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_CLOUDFLARE_WEB_ANALYTICS_TOKEN;
  if (!token || document.querySelector("script[data-cf-beacon]")) {
    return;
  }

  const script = document.createElement("script");
  script.defer = true;
  script.src = "https://static.cloudflareinsights.com/beacon.min.js";
  script.setAttribute("data-cf-beacon", JSON.stringify({ token }));
  document.head.appendChild(script);
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

// Vercel Web Analytics staat niet aan voor dit project. De componenten laden dan
// /_vercel/insights/script.js, wat elke sessie een 404 in de console gaf. Ze
// worden daarom alleen gerenderd als de omgeving ze expliciet aanzet.
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
const vercelAnalyticsEnabled = env?.VITE_VERCEL_ANALYTICS === '1';

// Foutbudget: telt consolefouten zodat een stille foutenserie zichtbaar wordt in
// plaats van te verdwijnen tussen de ruis.
installConsoleErrorBudget();

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
    {vercelAnalyticsEnabled ? <Analytics /> : null}
    {vercelAnalyticsEnabled ? <SpeedInsights /> : null}
  </React.StrictMode>
);

loadCloudflareWebAnalytics();

if ("serviceWorker" in navigator && window.location.protocol === "https:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Offline support is optional; the online app must keep working if registration fails.
    });
  });
}
