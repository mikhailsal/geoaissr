// Shared by the sender and receiver. Never stringify a rejection, event or DOM node here.
const hidden = '[redacted]';
const sensitive =
  /(?:https?|wss?|ftp):|auth(?:orization)?|bearer|basic\b|cookie|credential|password|passwd|passphrase|secret|token|session|account|private|username|passcode|access[-_ ]?key|api[-_ ]?key|(?:^|\W)(?:sid|pwd|key|user|email|code|id|login|address|ip|pin)\b|(?:user|player|device|client|room|connection)[-_ ]?id|mozilla\/5|applewebkit|(?:data|blob|file|mailto|javascript):|[=<>"'`@?#%/\\{}]|\p{C}/iu;
const opaque =
  /[a-f0-9]{12}|\d{8}|[\w-]{24}|(?:sk[-_]|pk[-_]|ghp_|github_pat_|xoxb-|akia|aiza)\w{6}|[a-z0-9_-]{16,}\d[a-z0-9_-]*/i;
const address =
  /(?:\b(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b|::|(?:[a-f\d]{1,4}:){2}|\b[\w-]+\.[a-z]{2,}\b/i;

// Errors can interpolate arbitrary user input, even without quotes or a field label.
// Retain diagnostic vocabulary, not unknown words, literal values or property names.
const diagnostic = new Set(
  `uncaught exception error typeerror referenceerror syntaxerror rangeerror urierror evalerror
   aggregateerror domexception aborterror networkerror securityerror invalidstateerror
   notallowederror notsupportederror dataerror operationerror quotaexceedederror
   script runtime internal unknown unhandled promise rejection rejected non-error thrown
   failed failure failing broken crash crashed unavailable unsupported disabled denied blocked
   timeout timed out aborted exceeded unexpected invalid illegal missing required maximum size
   cannot can not could unable to read reading write set get access properties property of on
   undefined null is a an the in for from with no has been was be as at or and by this
   function object value array string number length constructor defined initialized execute
   call stack overflow memory allocation buffer detached transfer clone load loading resource
   fetch network request import module dynamically imported parse json input end position
   canvas offscreen offscreencanvas webgl webgl2 gpu renderer render rendering draw frame
   avatar avatars animation shader link compile compilation context lost loss restored
   create creation init initialize initialization worker fallback falling back main thread
   start stopped terminated message postmessage event handler software hardware performance
   resizeobserver loop switched caveat reset disconnected connection socket websocket test boom`.split(
    /\s+/,
  ),
);

function summary(text: string): string {
  if (!text) return '';
  return text
    .split(' ')
    .map((word) => {
      if (word === hidden || diagnostic.has(word.replace(/[.:,()]/g, '').toLowerCase()))
        return word;
      return hidden;
    })
    .join(' ')
    .replace(/(?:\[redacted\] ){1,}\[redacted\]/g, hidden);
}

// Public display names have already passed through the server's secret masker.
// Ignore apostrophes inside names only when scanning for credential markers.
export function cleanTelemetryName(value: string): string {
  const text = value.slice(0, 2048);
  if (/^(?:Author|Key)$/i.test(text)) return text;
  const marker = text.replace(/(?<=\p{L})'(?=\p{L})/gu, '-').search(sensitive);
  const prefix = marker < 0 ? text : text.slice(0, text.lastIndexOf(' ', marker) + 1);
  const words = prefix.trim().split(/\s+/u).filter(Boolean);
  const safe = words.map((word) => {
    if (word === hidden) return word;
    return opaque.test(word) || address.test(word) || !/^[\p{L}\p{M}\p{N}\p{So}_'’-]+$/u.test(word)
      ? hidden
      : word;
  });
  if (marker >= 0 && safe.at(-1) !== hidden) safe.push(hidden);
  return safe.join(' ').slice(0, 20);
}

// Match whole renderer labels only. Basic credentials and arbitrary path
// segments must still trigger redaction, even in the GPU field.
const knownRenderer =
  /^(?:Microsoft Basic Render Driver|NVIDIA GeForce (?:RTX|GTX) \d{3,4}(?: Ti| SUPER)?\/PCIe(?:\/SSE2)?)$/;
const linuxAngleRenderer =
  /^ANGLE \(NVIDIA(?: Corporation)?, NVIDIA GeForce (?:RTX|GTX) \d{3,4}(?: Ti| SUPER)?\/PCIe\/SSE2, OpenGL \d\.\d\.\d\)$/;

export function cleanTelemetryText(value: string, max: number): string {
  if (!Number.isFinite(max) || max < 1) return '';
  if (max === 20) return cleanTelemetryName(value);
  if (max === 160 && (knownRenderer.test(value) || linuxAngleRenderer.test(value))) return value;
  // Bound raw work too. Cut the entire tail at a field marker: a password, URL or
  // quoted value may contain spaces, punctuation, line breaks or terminal escapes.
  const text = value.slice(0, 2048);
  const marker = text.search(sensitive);
  // Drop the local part of an email, scheme, path prefix or partial identifier too.
  const cut = marker < 0 ? -1 : text.lastIndexOf(' ', marker) + 1;
  const prefix = (cut < 0 ? text : text.slice(0, cut)).trim().replace(/\s+/g, ' ');
  // Chromium's reduced version resembles IPv4. Only accept the entire canonical
  // browser label, never a bare dotted quad or an address in a longer string.
  if (max === 80 && marker < 0 && /^(?:Chrome|Edge|Opera) [1-9]\d{2}\.0\.0\.0$/.test(prefix))
    return prefix;
  const safe = prefix
    .split(' ')
    .map((word) => {
      // ANGLE reports a PCI device code in parentheses, not a device serial number.
      if (/^\(0x[\da-f]{8}\)$/i.test(word)) return word;
      return opaque.test(word) || address.test(word) || /[^\w.,:()+[\] -]/.test(word)
        ? hidden
        : word;
    })
    .join(' ');
  // The protocol reserves 200 characters for errors; shorter fields carry setup,
  // version and renderer labels (including driver/model numbers).
  const result = max >= 200 ? summary(safe) : safe;
  return `${result}${cut < 0 || result.endsWith(hidden) ? '' : ` ${hidden}`}`
    .trim()
    .slice(0, Math.min(max, 200));
}

const functionName = /^(?:async |new )?[a-z_$][\w$]*(?:\.[a-z_$][\w$]*){0,3}$/i;
// Anonymous function syntax from Firefox and Chromium. Keep the source,
// never the unrecognized name. Do not accept arbitrary prose as a frame.
const anonymousName = /^((?:[a-z_$][\w$]*\.)*[a-z_$][\w$]*)(?:\.<anonymous>|\/<)$/i;
const filename = /^[\w-]{1,48}(?:\.min|\.svelte)?\.(?:[cm]?js|ts|svelte)$/i;

function locationOnly(location: string): string | null {
  const match = /^(\S+):(\d{1,7}:\d{1,7})$/.exec(location);
  if (!match?.[1] || !match[2]) return null;
  const path = match[1].split(/[?#]/, 1)[0] ?? '';
  if (/^[a-z]+:\/\/[^/]*$/i.test(path)) return null;
  const file = path.split(/[\\/]/).at(-1) ?? '';
  if (!filename.test(file) || sensitive.test(file) || opaque.test(file)) return null;
  return `${file}:${match[2]}`;
}

function frame(line: string): string | null {
  if (/\p{C}/u.test(line)) return null;
  let name = '';
  let location: string;
  if (line.startsWith('at ')) {
    const body = line.slice(3);
    const start = body.indexOf(' (');
    if (start >= 0 && !body.endsWith(')')) return null;
    if (start >= 0) name = body.slice(0, start);
    location = start < 0 ? body : body.slice(start + 2, -1);
  } else {
    const separator = line.indexOf('@');
    if (separator < 0) return null;
    name = line.slice(0, separator);
    location = line.slice(separator + 1);
    if (!/^(?:(?:https?|file|webpack):\/\/|\/)/.test(location)) return null;
  }
  const source = locationOnly(location);
  if (!source) return null;
  if (!name) return `at ${source}`;
  if (name.length > 64 || opaque.test(name)) return null;
  const anonymous = anonymousName.exec(name)?.[1];
  if (anonymous) return sensitive.test(anonymous) ? null : `at ${source}`;
  if (!functionName.test(name) || sensitive.test(name)) return null;
  return `at ${name} (${source})`;
}

export function cleanTelemetryStack(value: string): string {
  let result = '';
  for (const line of value.slice(0, 16384).split('\n', 64)) {
    const next = frame(line.trim());
    if (!next) continue;
    if (result.length + next.length + (result ? 1 : 0) > 600) break;
    result += (result ? '\n' : '') + next;
  }
  return result;
}
