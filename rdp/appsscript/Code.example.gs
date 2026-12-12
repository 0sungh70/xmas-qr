/*******************************************************************
 * 지역 유통 발주·정산 — 공용 장부 API (Google Apps Script)
 * 배포: 웹 앱 / 실행 계정: 나 / 액세스: 모든 사용자
 * 저장소: Google Sheets (records 시트) — 레코드 단위 upsert, rev 기준 병합
 *******************************************************************/

var SHEET_ID = '여기에_스프레드시트_ID';
var TOKEN    = 'RDPSYNC-여기에-아무-긴-문자열';
var TAB      = 'records';
var HEADER   = ['uid', 'kind', 'rev', 'updatedAt', 'deleted', 'json', 'by', 'serverTime'];

function doGet(e) {
  var p = (e && e.parameter) ? e.parameter : {};
  var out = process(p);
  var cb = p.callback;
  if (cb) {
    return ContentService
      .createTextOutput(cb + '(' + JSON.stringify(out) + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var p = {};
  try { p = JSON.parse(e.postData.contents); } catch (err) { p = { action: 'error' }; }
  var out = process(p);
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function process(p) {
  var now = new Date().getTime();
  try {
    if (String(p.token || '') !== TOKEN) {
      return { ok: false, error: 'token', serverTime: now };
    }
    var action = String(p.action || 'pull');
    if (action === 'ping') return ping(now);
    if (action === 'pull') return pull(p, now);
    if (action === 'push') return push(p, now);
    return { ok: false, error: 'unknown action', serverTime: now };
  } catch (err) {
    return { ok: false, error: String(err), serverTime: now };
  }
}

function sheet() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(TAB);
  if (!sh) sh = ss.insertSheet(TAB);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEADER.length).setValues([HEADER]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function ping(now) {
  var sh = sheet();
  return { ok: true, pong: true, rows: Math.max(0, sh.getLastRow() - 1), serverTime: now };
}

function pull(p, now) {
  var sh = sheet();
  var last = sh.getLastRow();
  var recs = [];
  if (last > 1) {
    var values = sh.getRange(2, 1, last - 1, HEADER.length).getValues();
    for (var i = 0; i < values.length; i++) {
      var r = values[i];
      if (!r[0]) continue;
      recs.push({
        uid: String(r[0]),
        kind: String(r[1]),
        rev: Number(r[2]) || 0,
        updatedAt: Number(r[3]) || 0,
        deleted: (r[4] === true || String(r[4]) === 'true') ? true : false,
        json: r[5] ? String(r[5]) : '',
        by: r[6] ? String(r[6]) : ''
      });
    }
  }
  return { ok: true, records: recs, count: recs.length, serverTime: now };
}

function push(p, now) {
  var incoming = p.records || [];
  if (!incoming.length) return { ok: true, applied: 0, skipped: 0, serverTime: now };

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return { ok: false, error: 'busy', serverTime: now };

  try {
    var sh = sheet();
    var last = sh.getLastRow();
    var index = {};
    if (last > 1) {
      var uids = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = 0; i < uids.length; i++) {
        if (uids[i][0]) index[String(uids[i][0])] = i + 2;
      }
    }
    var applied = 0, skipped = 0, appended = [];
    for (var j = 0; j < incoming.length; j++) {
      var rec = incoming[j];
      if (!rec || !rec.uid) { skipped++; continue; }
      var rev = Number(rec.rev) || 0;
      var upd = Number(rec.updatedAt) || 0;
      var row = index[String(rec.uid)];
      if (!row) {
        appended.push([
          String(rec.uid), String(rec.kind || ''), rev, upd,
          rec.deleted ? true : false,
          JSON.stringify(rec.json === undefined ? null : rec.json),
          String(rec.by || p.clientId || ''), now
        ]);
        applied++;
        continue;
      }
      var curRev = Number(sh.getRange(row, 3).getValue()) || 0;
      var curUpd = Number(sh.getRange(row, 4).getValue()) || 0;
      if (rev > curRev || (rev === curRev && upd > curUpd)) {
        sh.getRange(row, 2, 1, 7).setValues([[
          String(rec.kind || ''), rev, upd,
          rec.deleted ? true : false,
          JSON.stringify(rec.json === undefined ? null : rec.json),
          String(rec.by || p.clientId || ''), now
        ]]);
        applied++;
      } else {
        skipped++;
      }
    }
    if (appended.length) {
      sh.getRange(sh.getLastRow() + 1, 1, appended.length, HEADER.length).setValues(appended);
    }
    SpreadsheetApp.flush();
    return { ok: true, applied: applied, skipped: skipped, serverTime: now };
  } finally {
    lock.releaseLock();
  }
}

/* 배포 확인용 수동 실행 */
function selfTest() {
  var r = pull({}, new Date().getTime());
  Logger.log(JSON.stringify({ ok: r.ok, count: r.count }));
}
