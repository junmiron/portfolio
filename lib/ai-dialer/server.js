"use strict";

const dns = require("node:dns").promises;
const net = require("node:net");

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(body);
}

function sendText(res, status, body, contentType) {
  res.statusCode = status;
  res.setHeader("Content-Type", contentType || "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(body);
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
    if (typeof req.body === "string") return req.body;
    return req.body;
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readJson(req) {
  const body = await readBody(req);
  if (body && typeof body === "object") return body;
  if (!body) return {};
  if (typeof body !== "string") return body;
  return JSON.parse(body);
}

async function readForm(req) {
  const body = await readBody(req);
  if (body && typeof body === "object") {
    const out = {};
    Object.keys(body).forEach(function (k) { out[k] = Array.isArray(body[k]) ? body[k][0] : body[k]; });
    return out;
  }
  const params = new URLSearchParams(typeof body === "string" ? body : "");
  const out = {};
  params.forEach(function (value, key) { out[key] = value; });
  return out;
}

function isPrivateIp(address) {
  if (!address) return true;
  const ip = String(address).toLowerCase();
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    if (p.length !== 4 || p.some(function (n) { return Number.isNaN(n) || n < 0 || n > 255; })) return true;
    if (p[0] === 0 || p[0] === 10 || p[0] === 127) return true;
    if (p[0] === 169 && p[1] === 254) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true;
    if (p[0] >= 224) return true;
    if (p[0] === 192 && p[1] === 0 && p[2] === 0) return true;
    if (p[0] === 198 && (p[1] === 18 || p[1] === 19)) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.indexOf("::ffff:") === 0) return isPrivateIp(ip.slice(7));
    if (ip.indexOf("fc") === 0 || ip.indexOf("fd") === 0) return true;
    if (ip.indexOf("fe8") === 0 || ip.indexOf("fe9") === 0 || ip.indexOf("fea") === 0 || ip.indexOf("feb") === 0) return true;
    if (ip.indexOf("ff") === 0) return true;
    return false;
  }
  return false;
}

async function validatePublicHttpUrl(raw) {
  if (!raw || typeof raw !== "string") throw new Error("A provider URL is required");
  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch (e) {
    throw new Error("Invalid provider URL");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http(s) provider URLs are supported");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Credentials must not be embedded in the provider URL");
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) throw new Error("Provider URL host is missing");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    throw new Error("Local provider hosts are not reachable from the Vercel relay; use browser-direct mode for localhost hosts");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Private network provider hosts are not allowed through the Vercel relay");
    return parsed;
  }
  let records;
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch (e) {
    throw new Error("Could not resolve provider host: " + host);
  }
  if (!records || !records.length) throw new Error("Provider host did not resolve: " + host);
  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error("Provider host resolves to a private address and cannot be used through the Vercel relay");
    }
  }
  return parsed;
}

function getOrigin(req) {
  const headers = req.headers || {};
  const forwardedProto = String(headers["x-forwarded-proto"] || "").split(",")[0].trim();
  const forwardedHost = String(headers["x-forwarded-host"] || "").split(",")[0].trim();
  const host = (forwardedHost || String(headers.host || "").split(",")[0].trim());
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) throw new Error("Invalid request host");
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const proto = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto : (isLocal ? "http" : "https");
  return proto + "://" + host;
}

function cleanString(value, maxLength) {
  if (value === undefined || value === null) return "";
  const s = String(value);
  return s.length > maxLength ? s.slice(0, maxLength) : s;
}

function cleanLlmConfig(raw) {
  if (!raw || typeof raw !== "object") return { mode: "offline" };
  const mode = raw.mode === "openai-compatible" ? "openai-compatible" : "offline";
  if (mode === "offline") return { mode: "offline" };
  return {
    mode: mode,
    baseUrl: cleanString(raw.baseUrl, 500).trim(),
    model: cleanString(raw.model, 200).trim(),
    apiKey: cleanString(raw.apiKey, 500).trim(),
  };
}

async function callJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs || 30000);
  try {
    const res = await fetch(url, Object.assign({}, options || {}, { signal: controller.signal }));
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
    return { status: res.status, ok: res.ok, text: text, json: json, headers: res.headers };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  sendJson: sendJson,
  sendText: sendText,
  readBody: readBody,
  readJson: readJson,
  readForm: readForm,
  validatePublicHttpUrl: validatePublicHttpUrl,
  isPrivateIp: isPrivateIp,
  getOrigin: getOrigin,
  cleanString: cleanString,
  cleanLlmConfig: cleanLlmConfig,
  callJson: callJson,
};
