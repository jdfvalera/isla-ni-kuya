/**
 * Isla ni Kuya: saves quest photos and videos into your Google Drive.
 *
 * Runs as you, so everything lands in your Drive:
 *   Isla ni Kuya / <player> / 2027-05-14 16.20 <quest> – <player> (IMG_1234).MOV
 *
 * The app sends each file in chunks. This script opens a Drive resumable upload session for it
 * and passes each chunk on, so big videos survive patchy signal.
 *
 * Setup is in the README ("Google Drive uploads"). Script properties, all optional:
 *   FIREBASE_PROJECT_ID  Only accept uploads from players in a real game. Strongly recommended.
 *   FOLDER_ID            Drive folder to save into. Created on the first upload if unset.
 *   SHARE_LINKS          Set to "false" to keep files private. The app's thumbnails and the
 *                        shared folder link then only work for people you share with yourself.
 */

var ROOT_NAME = 'Isla ni Kuya';
var MAX_BYTES = 1024 * 1024 * 1024; // 1 GiB, same as the app
var SESSION_TTL = 6 * 60 * 60; // seconds; the longest CacheService keeps anything

function doGet() {
  return json({ ok: true, service: 'isla-ni-kuya-upload' });
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    switch (req.action) {
      case 'start': return json(start(req));
      case 'chunk': return json(chunk(req));
      case 'status': return json(status(req));
      case 'folder': return json(folder(req));
      default: fail('Unknown action.');
    }
  } catch (err) {
    return json({ ok: false, error: String((err && err.message) || err), code: (err && err.code) || null });
  }
}

/** Open a Drive upload session for one file. */
function start(req) {
  var size = Number(req.size);
  if (!(size > 0) || size > MAX_BYTES) fail('That file is empty or bigger than 1 GB.');
  var player = checkPlayer(req.token, req.game, req.player);
  var type = String(req.type || 'application/octet-stream').slice(0, 100);
  var dir = withLock(function () { return childFolder(rootFolder(), player); });

  var meta = {
    name: fileName(req, player),
    parents: [dir.getId()],
    mimeType: type,
    description: String(req.quest || '').slice(0, 500) + '\n' + player + ' · ' + req.points + ' pt(s)',
  };
  var res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    payload: JSON.stringify(meta),
    headers: {
      Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
      'X-Upload-Content-Type': type,
      'X-Upload-Content-Length': String(size),
    },
    muteHttpExceptions: true,
  });
  var session = header(res, 'location');
  if (res.getResponseCode() !== 200 || !session) {
    fail('Google Drive refused the upload (' + res.getResponseCode() + ').', 'busy');
  }
  var uploadId = Utilities.getUuid();
  CacheService.getScriptCache().put(uploadId, JSON.stringify({ session: session, size: size, type: type }), SESSION_TTL);
  return { ok: true, uploadId: uploadId };
}

/** Pass one chunk on to Drive. Chunks must be multiples of 256 KiB, except the last. */
function chunk(req) {
  var up = session(req.uploadId);
  var bytes = Utilities.base64Decode(String(req.data || ''));
  var offset = Number(req.offset);
  if (!bytes.length || !(offset >= 0) || offset + bytes.length > up.size) fail('Bad chunk.');
  var res = UrlFetchApp.fetch(up.session, {
    method: 'put',
    contentType: up.type,
    payload: bytes,
    headers: {
      Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
      'Content-Range': 'bytes ' + offset + '-' + (offset + bytes.length - 1) + '/' + up.size,
    },
    muteHttpExceptions: true,
    followRedirects: false,
  });
  return progress(res, up);
}

/** How much of the file Drive has, for resuming after the app was closed. */
function status(req) {
  var up = session(req.uploadId);
  var res = UrlFetchApp.fetch(up.session, {
    method: 'put',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'Content-Range': 'bytes */' + up.size },
    muteHttpExceptions: true,
    followRedirects: false,
  });
  return progress(res, up);
}

/** The shared folder, for the "Open the shared Drive folder" link in the app. */
function folder(req) {
  checkPlayer(req.token, req.game, '');
  var dir = withLock(rootFolder);
  return { ok: true, url: dir.getUrl() };
}

// ── Helpers ───────────────────────────────────────────────────────────

function progress(res, up) {
  var code = res.getResponseCode();
  if (code === 308) {
    var range = header(res, 'range'); // e.g. "bytes=0-4194303"
    return { ok: true, done: false, received: range ? Number(range.split('-')[1]) + 1 : 0 };
  }
  if (code === 200 || code === 201) {
    var id = JSON.parse(res.getContentText()).id;
    share(DriveApp.getFileById(id));
    return { ok: true, done: true, received: up.size, fileId: id, url: 'https://drive.google.com/file/d/' + id + '/view' };
  }
  if (code === 404 || code === 410) fail('The upload expired. Starting it again.', 'expired');
  fail('Google Drive error ' + code + '.', code >= 500 || code === 429 ? 'busy' : null);
}

function session(uploadId) {
  var raw = uploadId && CacheService.getScriptCache().get(String(uploadId));
  if (!raw) fail('The upload expired. Starting it again.', 'expired');
  return JSON.parse(raw);
}

/**
 * Check the uploader is a player and return their name. With FIREBASE_PROJECT_ID set, we read the
 * phone's login (games/ISLA/logins/<uid>) and then the player, using the player's own sign-in
 * token, so Firestore checks the token and the security rules apply.
 */
function checkPlayer(token, game, fallbackName) {
  if (!/^[A-Z]{4}$/.test(String(game))) fail('Bad game code.');
  var project = prop('FIREBASE_PROJECT_ID');
  if (!project) return cleanName(fallbackName);
  if (!token) fail('Not signed in. Reload the app and try again.', 'auth');

  var base = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(project) +
    '/databases/(default)/documents/games/' + game;
  var login = firestoreGet(base + '/logins/' + encodeURIComponent(tokenUid(token)), token, 'Log in to the app first.');
  var pid = login.pid && login.pid.stringValue;
  if (!pid) fail('Log in to the app first.', 'auth');
  var player = firestoreGet(base + '/players/' + encodeURIComponent(pid), token, 'Your player is not on the island.');
  return cleanName(player.name && player.name.stringValue);
}

/** Read one Firestore document's fields as the player. */
function firestoreGet(url, token, notFound) {
  var res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  var code = res.getResponseCode();
  if (code === 404) fail(notFound, 'auth');
  if (code === 401 || code === 403) fail('Your sign-in was not accepted. Reload the app and try again.', 'auth');
  if (code !== 200) fail('Could not check your player (' + code + ').', 'busy');
  return JSON.parse(res.getContentText()).fields || {};
}

/** The uid inside a Firebase ID token. Firestore verifies the token itself when we use it. */
function tokenUid(token) {
  var part = String(token).split('.')[1] || '';
  while (part.length % 4) part += '=';
  var claims = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(part)).getDataAsString());
  if (!claims.user_id && !claims.sub) fail('Bad sign-in token.', 'auth');
  return claims.user_id || claims.sub;
}

function rootFolder() {
  var id = prop('FOLDER_ID');
  if (id) return DriveApp.getFolderById(id); // a folder you picked: its sharing is up to you
  var dir = DriveApp.createFolder(ROOT_NAME);
  share(dir);
  PropertiesService.getScriptProperties().setProperty('FOLDER_ID', dir.getId());
  return dir;
}

function childFolder(parent, name) {
  var found = parent.getFoldersByName(name);
  if (found.hasNext()) return found.next();
  var dir = parent.createFolder(name);
  share(dir);
  return dir;
}

function share(item) {
  if (prop('SHARE_LINKS') === 'false') return;
  try {
    item.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    // Some Workspace accounts block link sharing. The file is still saved.
  }
}

function fileName(req, player) {
  var when = Utilities.formatDate(new Date(Number(req.at) || Date.now()), 'Asia/Manila', 'yyyy-MM-dd HH.mm');
  var quest = String(req.quest || 'Quest').replace(/[\\/:*?"<>|\n]+/g, ' ').trim();
  if (quest.length > 60) quest = quest.slice(0, 57).trim() + '…';
  var original = String(req.name || '').replace(/[\\/:*?"<>|\n]+/g, ' ').trim();
  var ext = (original.match(/\.[A-Za-z0-9]{1,5}$/) || [''])[0];
  var base = original.replace(/\.[A-Za-z0-9]{1,5}$/, '').slice(0, 40);
  return when + ' ' + quest + ' – ' + player + (base ? ' (' + base + ')' : '') + ext;
}

function cleanName(name) {
  var s = String(name || '').replace(/[\\/:*?"<>|\n]+/g, ' ').trim().slice(0, 20);
  return s || 'Player';
}

function withLock(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail('Busy, trying again.', 'busy');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function header(res, name) {
  var headers = res.getAllHeaders();
  for (var key in headers) {
    if (key.toLowerCase() === name) return String(headers[key]);
  }
  return null;
}

function prop(key) {
  return PropertiesService.getScriptProperties().getProperty(key);
}

function fail(message, code) {
  var err = new Error(message);
  err.code = code || null;
  throw err;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
