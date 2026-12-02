const net = require("node:net");

const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const PUBLIC_TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9]{2,59})$/;
const BLOCKED_TLDS = new Set([
  "local",
  "localhost",
  "internal",
  "invalid",
  "test",
  "example",
  "arpa",
  "lan",
  "corp",
  "home",
  "intranet",
  "localdomain",
]);

function isPublicHttpsDestination(destination) {
  if (destination.protocol !== "https:") return false;
  if (destination.username || destination.password) return false;
  if (destination.port !== "") return false;

  const hostname = destination.hostname.toLowerCase();
  if (!hostname || hostname.length > 253 || hostname.startsWith(".") || hostname.endsWith(".") || hostname.includes("..")) {
    return false;
  }

  const bareHost = hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
  if (net.isIP(bareHost) !== 0 || hostname.includes(":")) return false;

  const labels = hostname.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!DNS_LABEL_RE.test(label)) return false;
  }

  const tld = labels[labels.length - 1];
  if (!PUBLIC_TLD_RE.test(tld) || BLOCKED_TLDS.has(tld)) {
    return false;
  }

  return true;
}

function createWindowOpenHandler({ openExternal, onError }) {
  return ({ url }) => {
    let destination;
    try { destination = new URL(url); }
    catch { return { action: "deny" }; }

    if (isPublicHttpsDestination(destination)) {
      openExternal(destination.href).catch(onError);
    }
    return { action: "deny" };
  };
}

module.exports = { createWindowOpenHandler, isPublicHttpsDestination };
