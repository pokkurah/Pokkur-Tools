/* ポックル 心エコー記録サーバー（Apps Script・pokkur.ah で設置）
 *
 * 役割：心エコー検査の結果を Google ドライブのスプレッドシート「心エコー記録DB」に保存し、
 *       次回の検査で同じカルテ番号の「前回の結果」を読み出す（cardiac/index.html から使う）。
 *       1行＝1回の検査（カルテ番号＋検査日が同じなら上書き）。アーミックスと同じ項目を列にして、シートでも読めるようにしている。
 *
 * 設置手順：
 *   1. script.google.com で新しいプロジェクト「ポックル心エコー記録」を作り、このコードを貼る
 *   2. プロジェクトの設定 → スクリプト プロパティに STAFF_KEY（受付ボードと同じ院内キー）を追加
 *   3. 関数 setup を1回実行（権限を承認）→ ドライブに「ポックル 心エコー記録」フォルダと「心エコー記録DB」ができる
 *   4. デプロイ → 新しいデプロイ → 種類「ウェブアプリ」、実行＝自分、アクセス＝全員 → URL をコピー
 *   5. Pokkur-Tools の cardiac/index.html の ECHO_API にその URL を入れる
 *   コードを直したら「デプロイを管理」→ 編集 → 新バージョン（URLは変わらない）
 */
var SHEET = '心エコー記録';
var COLS = [
  ['id', 'ID'], ['saved', '保存日時'], ['date', '検査日'], ['no', 'カルテ番号'], ['name', '動物名'], ['sp', '動物種'], ['vet', '担当'],
  ['bw', '体重'], ['pm.mr', 'MR有無'], ['mrv', 'MR流速'], ['pm.mvc', '僧帽弁閉鎖点の異常'], ['pm.sam', 'SAMの有無'], ['pm.tr', 'TRの有無'],
  ['pm.shunt', 'その他短絡'], ['laao', 'LA/Ao'], ['ivsd', 'IVSd'], ['lvidd', 'LVIDd'], ['lvpwd', 'LVPWd'], ['fs', 'FS'],
  ['pav', '肺動脈流速'], ['pm.flat', '中隔壁の扁平化'], ['trv', '三尖弁逆流速'], ['aov', '大動脈流速'], ['e', 'E波'], ['a', 'A波'],
  ['pm.as', 'ASの有無'], ['pm.ar', 'ARの有無'], ['la', 'LA'], ['ao', 'Ao'], ['lvids', 'LVIDs'], ['lviddn', 'LVIDDN'],
  ['find', '検査所見'], ['json', 'データ']
];

function doGet(e) { return handle_(e && e.parameter || {}); }
function doPost(e) { var p = {}; try { p = JSON.parse(e.postData.contents); } catch (x) {} return handle_(p); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function handle_(p) {
  var key = PropertiesService.getScriptProperties().getProperty('STAFF_KEY');
  if (!key) return out_({ ok: false, err: 'nokey' });
  if (p.k !== key) return out_({ ok: false, err: 'auth' });
  try {
    if (p.action === 'ping') return out_({ ok: true, v: 1 });
    if (p.action === 'save') return out_(save_(p));
    if (p.action === 'hist') return out_(hist_(p.no));
    return out_({ ok: false, err: 'action' });
  } catch (err) {
    return out_({ ok: false, err: String(err && err.message || err) });
  }
}

function setup() { sheet_(); }

function sheet_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('SHEET_ID'), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    var fid = props.getProperty('FOLDER_ID'), folder = null;
    if (fid) { try { folder = DriveApp.getFolderById(fid); } catch (e) { folder = null; } }
    if (!folder) { folder = DriveApp.createFolder('ポックル 心エコー記録'); props.setProperty('FOLDER_ID', folder.getId()); }
    ss = SpreadsheetApp.create('心エコー記録DB');
    DriveApp.getFileById(ss.getId()).moveTo(folder);
    props.setProperty('SHEET_ID', ss.getId());
  }
  var sh = ss.getSheetByName(SHEET);
  if (!sh) {
    sh = ss.getSheets()[0]; sh.setName(SHEET);
    sh.getRange(1, 1, 1, COLS.length).setValues([COLS.map(function (c) { return c[1]; })]);
    sh.setFrozenRows(1);
    sh.getRange('C:D').setNumberFormat('@');
  }
  return sh;
}
function pick_(r, k) {
  if (k.indexOf('pm.') === 0) { var x = (r.pm || {})[k.slice(3)]; return x === '+' ? '+' : x === '-' ? '−' : ''; }
  if (k === 'find') return r.find || '';
  var v = (r.v || {})[k]; return v == null ? '' : v;
}
function save_(p) {
  var r; try { r = JSON.parse(p.rec); } catch (e) { return { ok: false, err: 'data' }; }
  if (!r || !r.no || !r.date) return { ok: false, err: 'data' };
  var lock = LockService.getScriptLock(); lock.waitLock(15000);
  try {
    var sh = sheet_(), id = r.no + '|' + r.date;
    var row = [id, new Date(), r.date, r.no, r.name || '', r.sp || '', r.vet || ''];
    for (var i = 7; i < COLS.length - 1; i++) row.push(pick_(r, COLS[i][0]));
    row.push(JSON.stringify(r));
    var f = sh.getRange('A:A').createTextFinder(id).matchEntireCell(true).findNext();
    var at = f ? f.getRow() : sh.getLastRow() + 1;
    sh.getRange(at, 1, 1, row.length).setValues([row]);
    return { ok: true };
  } finally { lock.releaseLock(); }
}
function hist_(no) {
  if (!no) return { ok: false, err: 'no' };
  var sh = sheet_(), n = sh.getLastRow() - 1; if (n < 1) return { ok: true, rows: [] };
  var hits = sh.getRange(2, 4, n, 1).createTextFinder(String(no)).matchEntireCell(true).findAll();
  var rows = hits.map(function (c) {
    try { return JSON.parse(sh.getRange(c.getRow(), COLS.length).getValue()); } catch (e) { return null; }
  }).filter(function (x) { return x && x.date; });
  rows.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  return { ok: true, rows: rows.slice(0, 5) };
}
