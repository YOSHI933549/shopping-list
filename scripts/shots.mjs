import fs from 'node:fs';
import path from 'node:path';
import { priceKey } from '../src/lib/price.js';
import { BACKUP_NUDGE_MIN_RECORDS, historyBackupJSON } from '../src/lib/historyBackup.js';
import { SUGGESTION_LIMIT } from '../src/lib/suggest.js';
import { build, serve, launch, root } from './lib.mjs';

build();
const out = path.join(root, 'shots');
fs.mkdirSync(out, { recursive: true });
const { server, url } = await serve();
const browser = await launch();

const stores = [
  { id: 'amazon', name: 'Amazon' }, { id: 'aeon', name: 'イオン' }, { id: 'matsukiyo', name: 'マツキヨ' }, { id: 'unset', name: '未設定' },
];
const today = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
let n = 0;
const it = (name, storeId, memo = '') => ({ id: `i${++n}`, name, storeId, memo, addedAt: new Date(2026, 9, 31, 9, n).toISOString() });
const mk = (items, extra = {}) => ({
  version: 1, stores, items, bought: [], regulars: [],
  settings: { aisleOrder: false, lastStoreId: 'aeon' }, ...extra,
});

const twenty = [
  it('キャベツ', 'aeon'), it('人参', 'aeon'), it('玉ねぎ', 'aeon'), it('えのき', 'aeon'), it('豚こま切れ', 'aeon'), it('鮭', 'aeon'),
  it('絹ごし豆腐', 'aeon'), it('納豆', 'aeon'), it('牛乳', 'aeon'), it('卵', 'aeon', 'Mサイズ'), it('食パン', 'aeon'), it('醤油', 'aeon'),
  it('ツナ缶', 'aeon'), it('麦茶', 'aeon'), it('冷凍うどん', 'aeon'),
  it('柔軟剤', 'matsukiyo', 'つめかえ用'), it('歯ブラシ', 'matsukiyo'), it('ティッシュ', 'matsukiyo'), it('絆創膏', 'matsukiyo'),
  it('ケーブル', 'amazon', 'USB-C 1m'), it('乾電池', 'amazon'),
];

const scenarios = {
  '00-home': { data: mk([it('牛乳', 'aeon'), it('食パン', 'aeon')]), startTab: 'home' },
  '01-empty': { data: mk([]) },
  '02-list-max': { data: mk(twenty) },
  '03-list-min': { data: mk([it('牛乳', 'aeon')]) },
  '04-aisle-on': {
    data: (() => {
      const items = [it('えのき', 'aeon'), it('豚こま切れ', 'aeon'), it('絹ごし豆腐', 'aeon'), it('柔軟剤', 'matsukiyo', 'つめかえ用'), it('歯ブラシ', 'matsukiyo')];
      const b = { ...it('キャベツ', 'aeon'), boughtAt: new Date().toISOString(), boughtDate: today() };
      return mk(items, { bought: [b], settings: { aisleOrder: true, lastStoreId: 'aeon' } });
    })(),
  },
  '05-add-sheet': {
    data: mk([]),
    run: async (page) => {
      await page.click('[data-action="open-add"]');
      await page.click('[data-testid="store-pills"] >> text=イオン');
      for (const x of ['豆腐', '豚こま切れ', 'えのき']) { await page.fill('#add-input', x); await page.press('#add-input', 'Enter'); }
    },
  },
  '06-regular': {
    data: mk([], { regulars: [
      { id: 'r1', name: '牛乳', storeId: 'aeon', memo: '' }, { id: 'r2', name: 'トイレットペーパー', storeId: 'matsukiyo', memo: '12ロール' },
      { id: 'r3', name: 'コーヒー豆', storeId: 'amazon', memo: '' }, { id: 'r4', name: '食パン', storeId: 'aeon', memo: '6枚切り' },
      { id: 'r5', name: 'ヨーグルト', storeId: 'aeon', memo: '' }, { id: 'r6', name: 'シャンプーつめかえ', storeId: 'matsukiyo', memo: '' },
    ], settings: { aisleOrder: false, lastStoreId: 'aeon', showRegularTab: true } }),
    run: (page) => page.click('.tab >> text=定期購入品'),
  },
  '07-mypage': { data: mk([it('牛乳', 'aeon')]), run: (page) => page.click('.tab >> text=マイページ') },
};

// 追加の確認用ショット（目視用）
scenarios['08-list-max-aisle'] = { data: { ...mk(twenty), settings: { aisleOrder: true, lastStoreId: 'aeon' } } };
scenarios['09-bought-sheet'] = { data: scenarios['04-aisle-on'].data, run: (page) => page.click('.done-bar') };
scenarios['10-list-max-scrolled'] = {
  data: mk(twenty), run: (page) => page.evaluate(() => { const m = document.querySelector('main'); m.scrollTop = m.scrollHeight; }),
};

// 値段メモ: 値段あり・なし・前回のみ・両方・長い名前
const withPrice = (x, price) => ({ ...x, price });
const priceData = mk([
  withPrice(it('牛乳', 'aeon'), 198),
  it('卵', 'aeon', 'Mサイズ'),
  withPrice(it('絹ごし豆腐', 'aeon'), 1280),
  withPrice(it('とても長い名前のおいしいプレミアム国産きめ細かな絹ごし豆腐（大容量パック）', 'aeon', '冷蔵コーナーの奥'), 12800),
  it('食パン', 'aeon'),
  withPrice(it('柔軟剤', 'matsukiyo', 'つめかえ用'), 458),
  it('歯ブラシ', 'matsukiyo'),
], { priceBook: {
  [priceKey('aeon', '牛乳')]: 188, [priceKey('aeon', '食パン')]: 1280, [priceKey('aeon', '絹ごし豆腐')]: 98,
  [priceKey('aeon', 'とても長い名前のおいしいプレミアム国産きめ細かな絹ごし豆腐（大容量パック）')]: 1234567,
  [priceKey('matsukiyo', '歯ブラシ')]: 330,
} });
scenarios['11-price'] = { data: priceData };
scenarios['12-price-aisle-sheet'] = {
  data: { ...priceData, settings: { aisleOrder: true, lastStoreId: 'aeon' } },
  run: (page) => page.click('[data-action="open-add"]').then(async () => { await page.fill('#add-input', 'ヨーグルト'); await page.fill('#price-input', '１２８円'); }),
};
scenarios['13-price-edit-sheet'] = {
  data: priceData, run: (page) => page.locator('.row', { hasText: '牛乳' }).locator('.nm').click(),
};

// 前回買った日。日付は撮影日からの相対なので、表示は「前回 M/D（N日前）」になる。
const isoOff = (days) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const boughtLine = (id, name, storeId, days, price) => ({
  id, itemId: null, name, storeId, date: isoOff(days), boughtAt: `${isoOff(days)}T03:00:00.000Z`, price, memo: '', source: 'migrate',
});
scenarios['14-last-date'] = {
  data: mk([
    withPrice(it('牛乳', 'aeon'), 198),
    it('卵', 'aeon', 'Mサイズ'),
    it('食パン', 'aeon'),
    withPrice(it('とても長い名前のおいしいプレミアム国産きめ細かな絹ごし豆腐（大容量パック）', 'aeon', '冷蔵コーナーの奥'), 12800),
    withPrice(it('柔軟剤', 'matsukiyo', 'つめかえ用'), 458),
  ], {
    priceBook: { [priceKey('aeon', '牛乳')]: 188, [priceKey('aeon', '食パン')]: 1280 },
    history: {
      version: 1,
      lines: [
        boughtLine('h-milk', '牛乳', 'aeon', -14, 188),
        boughtLine('h-bread', '食パン', 'aeon', -3, 1280),
        boughtLine('h-tofu', 'とても長い名前のおいしいプレミアム国産きめ細かな絹ごし豆腐（大容量パック）', 'aeon', -8, 98),
        boughtLine('h-soft', '柔軟剤', 'matsukiyo', -1, 430),
      ],
    },
  }),
};
scenarios['15-last-date-min'] = {
  data: mk([it('牛乳', 'aeon')], {
    history: { version: 1, lines: [boughtLine('h-milk', '牛乳', 'aeon', -14, null)] },
  }),
};
scenarios['16-unreadable'] = { raw: '{oops' };

async function pasteReceipt(page, text) {
  await page.click('[data-action="open-receipt"]');
  await page.fill('#receipt-text', text);
  await page.click('[data-action="receipt-read"]');
  await page.waitForSelector('[data-testid="receipt-totals"]');
}

const manyNames = ['牛乳', '卵', '食パン', 'キャベツ', '人参', '玉ねぎ', '豆腐', '納豆', '醤油', 'ツナ缶', '麦茶', 'りんご', 'バナナ', '豚肉', '鮭', 'ヨーグルト', 'バター', 'ジャム', 'お茶', 'とても長い名前の国産きめ細かな絹ごし豆腐'];
const manySum = manyNames.reduce((sum, _, i) => sum + 100 + i * 10, 0);
scenarios['17-receipt-many'] = {
  data: mk([it('牛乳', 'aeon')]),
  viewport: { width: 390, height: 5200 },
  scale: 1,
  run: async (page) => {
    const body = manyNames.map((name, i) => `${name} ${100 + i * 10}`).join('\n');
    await pasteReceipt(page, `${body}\n合計 ${manySum}`);
  },
};
scenarios['18-receipt-one'] = {
  data: mk([it('牛乳', 'aeon')]),
  run: (page) => pasteReceipt(page, '牛乳 198\n合計 198'),
};
scenarios['19-receipt-mismatch'] = {
  data: mk([]),
  run: (page) => pasteReceipt(page, '牛乳 200\n卵 300\n合計 460'),
};
scenarios['20-receipt-unknown'] = {
  data: mk([]),
  run: (page) => pasteReceipt(page, 'マツキヨ\n牛乳 198\n◆今週のおすすめ◆\n合計 198'),
};
scenarios['21-receipt-scan'] = {
  data: mk([]),
  run: (page) => page.click('[data-action="open-receipt"]'),
};
scenarios['22-receipt-scan-reading'] = {
  data: mk([]),
  shotInRun: true,
  run: async (page) => {
    const held = [];
    await page.route('**/ocr/**', (route) => { held.push(route); });
    await page.click('[data-action="open-receipt"]');
    const seen = page.waitForSelector('[data-testid="scan-progress"]');
    await page.locator('#receipt-camera').setInputFiles(path.join(root, 'tests/fixtures/sample-receipt.png'));
    await seen;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(out, '22-receipt-scan-reading.png') });
    await Promise.all(held.map((route) => route.abort().catch(() => {})));
  },
};
scenarios['23-receipt-scan-failed'] = {
  data: mk([]),
  run: async (page) => {
    await page.click('[data-action="open-receipt"]');
    await page.locator('#receipt-camera').setInputFiles({
      name: 'memo.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('これは画像ではありません'),
    });
    await page.waitForSelector('[data-testid="scan-failed"]');
  },
};

scenarios['45-receipt-scan-hard'] = {
  data: mk([]),
  run: async (page) => {
    await page.click('[data-action="open-receipt"]');
    await page.locator('#receipt-camera').setInputFiles(path.join(root, 'tests/fixtures/hard-receipt.png'));
    await page.waitForSelector('[data-testid="receipt-rows"]', { timeout: 180000 });
  },
};

const confirmLines = [
  'ｷﾞｭｳﾆｭｳ1L 198',
  'ﾀﾏｺﾞ10ｺ 258',
  'ｼﾞｭｳﾅﾝｻﾞｲ 398',
  'ﾖｰｸﾞﾙﾄ350g 128',
  'ｼﾞｭｰｽ500ml 158',
  'ｼｮｸﾊﾟﾝ6枚 138',
  'ｷｬﾍﾞﾂ 98',
  'ﾆﾝｼﾞﾝ 128',
  'ﾄｳﾌ 88',
  'ﾅｯﾄｳ 78',
  'ﾘﾝｺﾞ 198',
  'とても長い名前の国産きめ細かな絹ごし豆腐の半額シール付き 248',
];
const confirmSum = [198, 258, 398, 128, 158, 138, 98, 128, 88, 78, 198, 248].reduce((a, b) => a + b, 0);
scenarios['21-confirm-candidates-min'] = {
  data: mk([it('牛乳', 'aeon'), it('卵', 'aeon')]),
  run: (page) => pasteReceipt(page, `イオン\nｷﾞｭｳﾆｭｳ1L 198\n合計 198`),
};
scenarios['22-confirm-candidates-max'] = {
  data: mk(twenty),
  viewport: { width: 390, height: 6400 },
  scale: 1,
  run: (page) => pasteReceipt(page, `イオン\n${confirmLines.join('\n')}\n合計 ${confirmSum}`),
};

const goodsMin = {
  version: 2,
  receipts: [],
  lines: [{
    id: 'l1', goodsId: 'g1', name: 'ぎゅうにゅう', raw: 'ｷﾞｭｳﾆｭｳ1L 198', notation: 'ぎゅうにゅう1l',
    storeId: 'aeon', date: '2026-11-11', price: 198, source: 'receipt', itemId: null, memo: '',
  }],
  goods: [
    { id: 'g1', name: 'ぎゅうにゅう', aliases: [{ storeId: 'aeon', notation: 'ぎゅうにゅう1l' }], mergedInto: 'g2' },
    { id: 'g2', name: '牛乳', aliases: [{ storeId: 'matsukiyo', notation: 'ぎゅうにゅう' }], mergedInto: null },
  ],
};
const goodsMax = (() => {
  const goods = [];
  const lines = [];
  for (let i = 0; i < 12; i += 1) {
    const id = `g${i}`;
    const name = i === 0 ? '牛乳' : i === 4 ? 'とても長い名前の国産きめ細かな絹ごし豆腐（大容量パック）' : `作り例の品${i}`;
    goods.push({
      id,
      name,
      aliases: [
        { storeId: 'aeon', notation: `ひんぶつ${i}1l` },
        { storeId: 'matsukiyo', notation: `ながいひょうきのれしーとしょうひんばんごうつき${i}` },
      ],
      mergedInto: i === 1 ? 'g4' : null,
    });
    lines.push({
      id: `ln${i}`, goodsId: id, name, raw: `4901234567890 作り例${i} ｷﾞｭｳﾆｭｳ1L 198`, notation: `ひんぶつ${i}1l`,
      storeId: 'aeon', date: '2026-11-01', price: 100 + i, source: 'receipt', itemId: null, memo: '',
    });
  }
  return { version: 2, lines, receipts: [], goods };
})();
async function scrollSection(page, id) {
  await page.evaluate((sectionId) => {
    const sec = document.getElementById(sectionId);
    const main = sec?.closest('main');
    if (!sec || !main) return;
    const top = sec.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
    main.scrollTop = top;
  }, id);
}

async function openGoods(page) {
  await page.click('.tab >> text=マイページ');
  await page.click('[data-action="open-goods"]');
  await page.waitForSelector('[data-testid="goods-sheet"]');
}
scenarios['23-goods-min'] = {
  data: mk([], { history: goodsMin }),
  run: openGoods,
};
scenarios['24-goods-max'] = {
  data: mk([], { history: goodsMax }),
  viewport: { width: 390, height: 6400 },
  scale: 1,
  run: openGoods,
};

const keptLine = {
  id: 'h1', name: '牛乳', storeId: 'aeon', date: '2026-11-01', price: 198, source: 'check', memo: '', itemId: null,
};
const importFile = historyBackupJSON({
  version: 2,
  lines: [
    keptLine,
    {
      id: 'h2', name: 'とても長い名前の国産きめ細かな絹ごし豆腐（大容量パック）', storeId: 'aeon',
      date: '2026-11-02', price: 248, source: 'receipt', memo: '',
    },
  ],
  receipts: [{ id: 'r1', storeId: 'aeon', date: '2026-11-02', total: 446, tax: '税込', source: 'receipt', text: '', savedAt: '2026-11-02T00:00:00.000Z' }],
  goods: [{
    id: 'g1', name: '牛乳',
    aliases: [{ storeId: 'aeon', notation: 'ぎゅうにゅう1l' }, { storeId: 'matsukiyo', notation: 'ながいひょうきのれしーとしょうひん' }],
    mergedInto: null,
  }],
}, '2026-11-12T00:00:00.000Z');
scenarios['25-history-export'] = {
  data: mk([it('牛乳', 'aeon')], { history: { version: 2, lines: [keptLine], receipts: [], goods: [] } }),
  run: async (page) => {
    await page.click('.tab >> text=マイページ');
    await scrollSection(page, 'history-export-sec');
  },
};
scenarios['26-history-import'] = {
  data: mk([it('牛乳', 'aeon')], {
    history: {
      version: 2,
      lines: [keptLine],
      receipts: [],
      goods: [{ id: 'g1', name: '牛乳', aliases: [{ storeId: 'aeon', notation: 'ぎゅうにゅう1l' }], mergedInto: null }],
    },
  }),
  run: async (page) => {
    await page.click('.tab >> text=マイページ');
    await page.locator('#history-import-text').fill(importFile);
    await page.click('[data-action="history-import-preview"]');
    await scrollSection(page, 'history-import-sec');
  },
};
scenarios['27-backup-nudge'] = {
  data: mk([
    it('牛乳', 'aeon'),
    it('卵', 'aeon', 'Mサイズ'),
    it('とても長い名前のおいしいプレミアム国産きめ細かな絹ごし豆腐（大容量パック）', 'aeon', '冷蔵コーナーの奥'),
  ], {
    settings: {
      aisleOrder: false,
      lastStoreId: 'aeon',
      lastExportDate: isoOff(-31),
      lastExportAt: `${isoOff(-31)}T00:00:00.000Z`,
    },
    history: {
      version: 2,
      receipts: [],
      goods: [],
      lines: Array.from({ length: BACKUP_NUDGE_MIN_RECORDS }, (_, i) => ({
        id: `n${i}`,
        name: i === 0 ? '牛乳' : `記録${i}`,
        storeId: 'aeon',
        date: isoOff(-40),
        price: 100 + i,
        source: 'check',
        memo: '',
      })),
    },
  }),
};

scenarios['25-suggest-zero'] = {
  data: mk([]),
  run: async (page) => {
    await page.click('[data-action="open-add"]');
    await page.fill('#add-input', '牛乳');
  },
};
scenarios['26-suggest-one'] = {
  data: mk([], {
    history: {
      version: 2,
      lines: [{
        id: 'l1', goodsId: 'g1', name: 'ぎゅうにゅう', storeId: 'aeon', date: isoOff(-3),
        price: 198, source: 'receipt', memo: '', notation: 'ぎゅうにゅう1l',
      }],
      receipts: [],
      goods: [
        { id: 'g1', name: 'ぎゅうにゅう', aliases: [{ storeId: 'aeon', notation: 'ぎゅうにゅう1l' }], mergedInto: 'g2' },
        { id: 'g2', name: '牛乳', aliases: [{ storeId: 'matsukiyo', notation: 'ぎゅうにゅう' }], mergedInto: null },
      ],
    },
  }),
  run: async (page) => {
    await page.click('[data-action="open-add"]');
    await page.fill('#add-input', 'ｷﾞｭｳﾆｭｳ');
    await page.waitForSelector('#suggests .cand');
  },
};
const suggestNames = [
  '牛乳',
  '牛肉',
  '牛すじのとても長い名前の国産きめ細かな煮込み用（大容量）',
  '牛タン',
  '牛丼',
  '牛もつ',
  '牛脂',
];
const suggestLines = [];
suggestNames.forEach((name, index) => {
  const times = suggestNames.length - index;
  for (let n = 0; n < times; n += 1) {
    suggestLines.push({
      id: `s${index}-${n}`, name, storeId: 'aeon', date: isoOff(-(n + 1)), price: 100 + index,
      source: 'check', memo: '', itemId: null,
    });
  }
});
scenarios['27-suggest-max'] = {
  data: mk([], { history: { version: 2, lines: suggestLines, receipts: [], goods: [] } }),
  run: async (page) => {
    await page.click('[data-action="open-add"]');
    await page.fill('#add-input', '牛');
    await page.locator('#suggests .cand').nth(SUGGESTION_LIMIT - 1).waitFor();
    assertSuggestCount(page);
  },
};

const boughtNow = (name, storeId) => ({ ...it(name, storeId), boughtAt: new Date().toISOString(), boughtDate: today() });
scenarios['28-delete-empty'] = { data: mk([]) };
scenarios['29-delete-many'] = {
  data: mk(twenty, { bought: [boughtNow('ヨーグルト', 'aeon'), boughtNow('バター', 'aeon'), boughtNow('ジャム', 'aeon')] }),
};
scenarios['30-delete-arm'] = {
  data: mk(twenty),
  run: (page) => page.locator('.row').first().locator('[data-action="delete-item"]').click(),
};
scenarios['31-delete-undo'] = {
  data: mk(twenty),
  run: async (page) => {
    const btn = page.locator('.row').first().locator('[data-action="delete-item"]');
    await btn.click();
    await btn.click();
    await page.waitForSelector('[data-testid="undo-bar"] button');
  },
};
scenarios['32-delete-clear-confirm'] = {
  data: mk(twenty),
  run: async (page) => {
    await page.click('[data-testid="clear-list"]');
    await page.waitForSelector('[data-testid="confirm-clear-list"]');
  },
};
scenarios['33-delete-checked-confirm'] = {
  data: mk(
    [it('柔軟剤', 'matsukiyo', 'つめかえ用'), it('歯ブラシ', 'matsukiyo')],
    { bought: ['キャベツ', '人参', '玉ねぎ', '牛乳', '卵', '食パン', '豆腐', '納豆'].map((name) => boughtNow(name, 'aeon')) },
  ),
  run: async (page) => {
    await page.click('[data-testid="clear-checked"]');
    await page.waitForSelector('[data-testid="confirm-clear-checked"]');
  },
};

const historyGoods = [
  { id: 'g1', name: '牛乳', aliases: [{ storeId: 'aeon', notation: 'ぎゅうにゅう1l' }, { storeId: 'matsukiyo', notation: 'ぎゅうにゅう' }], mergedInto: null },
];
const historyNames = [
  ['牛乳', -1, 198], ['卵', -1, 258], ['食パン', -2, 138],
  ['とても長い名前の国産きめ細かな絹ごし豆腐（大容量パック）', -3, 12800],
  ['キャベツ', -4, 198], ['柔軟剤', -5, 458], ['歯ブラシ', -6, 330],
  ['麦茶', -8, 98], ['ツナ缶', -10, 168], ['納豆', -12, 78], ['醤油', -14, 248], ['冷凍うどん', -20, 198],
];
const historyLines = historyNames.map(([name, days, price], index) => ({
  id: `h${index}`, itemId: null, name, storeId: index === 5 || index === 6 ? 'matsukiyo' : 'aeon',
  date: isoOff(days), boughtAt: `${isoOff(days)}T03:00:00.000Z`, price, memo: '', source: 'check',
  goodsId: index === 0 ? 'g1' : null,
}));
const historyMany = mk([it('牛乳', 'aeon')], {
  priceBook: { [priceKey('aeon', '牛乳')]: 198 },
  history: {
    version: 2,
    lines: historyLines,
    receipts: [{ id: 'r1', storeId: 'aeon', date: isoOff(-1), source: 'receipt', text: '牛乳 198', savedAt: new Date().toISOString() }],
    goods: historyGoods,
  },
});
scenarios['34-history-empty'] = {
  data: mk([]),
  run: async (page) => {
    await page.click('.tab >> text=マイページ');
    await page.locator('#history-sec').scrollIntoViewIfNeeded();
  },
};
scenarios['35-history-many'] = {
  data: historyMany,
  viewport: { width: 390, height: 3000 },
  scale: 1,
  run: (page) => page.click('.tab >> text=マイページ'),
};
scenarios['36-history-clear-confirm'] = {
  data: historyMany,
  run: async (page) => {
    await page.click('.tab >> text=マイページ');
    await page.click('[data-testid="clear-history"]');
    await page.waitForSelector('[data-testid="confirm-history-all"]');
  },
};
scenarios['37-history-one-confirm'] = {
  data: historyMany,
  run: async (page) => {
    await page.click('.tab >> text=マイページ');
    await page.locator('[data-action="delete-history"]').first().click();
    await page.waitForSelector('[data-testid="confirm-history-one"]');
  },
};

function monthDate(offset, day) {
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  first.setDate(Math.min(day, last));
  const p = (n) => String(n).padStart(2, '0');
  return `${first.getFullYear()}-${p(first.getMonth() + 1)}-${p(first.getDate())}`;
}
const d0 = (day) => monthDate(0, day);
const d1 = (day) => monthDate(-1, day);
const d2 = (day) => monthDate(-2, day);
const longName = 'とても長い名前の国産きめ細かな絹ごし豆腐（大容量パック）';
const purchaseGoods = [
  { id: 'g1', name: 'ぎゅうにゅう', aliases: [{ storeId: 'aeon', notation: 'ぎゅうにゅう1l' }], mergedInto: 'g2' },
  { id: 'g2', name: '牛乳', aliases: [{ storeId: 'matsukiyo', notation: 'ぎゅうにゅう' }], mergedInto: null },
];
function pLine(id, name, storeId, date, price, extra = {}) {
  return {
    id, itemId: null, name, storeId, date, price,
    boughtAt: extra.boughtAt ?? (date ? `${date}T03:00:00.000Z` : null),
    memo: '', source: 'check', ...extra,
  };
}
const purchaseLines = [
  pLine('p1', '牛乳', 'aeon', d0(12), 188, { goodsId: 'g2', boughtAt: `${d0(12)}T02:00:00.000Z` }),
  pLine('p2', '牛乳', 'matsukiyo', d0(12), 198, { goodsId: 'g2', boughtAt: `${d0(12)}T08:00:00.000Z` }),
  pLine('p3', '卵', 'aeon', d0(12), 258, { boughtAt: `${d0(12)}T04:00:00.000Z` }),
  pLine('p4', '卵', 'aeon', d0(12), null, { boughtAt: `${d0(12)}T06:00:00.000Z` }),
  pLine('p5', longName, 'aeon', d0(11), 12800),
  pLine('p6', '食パン', 'aeon', d0(10), 138),
  pLine('p7', '牛肉', 'aeon', d0(8), 580),
  pLine('p8', 'キャベツ', 'aeon', d0(6), 198),
  pLine('p9', 'ツナ缶', 'aeon', d0(7), 168),
  pLine('p10', '柔軟剤', 'matsukiyo', d0(4), 458),
  pLine('p11', '牛乳', 'aeon', d0(4), null, { goodsId: 'g2' }),
  pLine('p12', '歯ブラシ', 'amazon', d0(3), 330),
  pLine('p13', '麦茶', 'aeon', d0(2), null),
  pLine('p14', '人参', 'aeon', d0(2), null),
  pLine('p15', '納豆', 'aeon', d0(1), 78),
  pLine('p16', '牛乳', 'aeon', d1(20), 158, { goodsId: 'g2' }),
  pLine('p17', '卵', 'aeon', d1(20), 248),
  pLine('p18', '豚肉', 'aeon', d1(18), 398),
  pLine('p19', '鮭', 'aeon', d1(15), 498),
  pLine('p20', '豆腐', 'aeon', d1(12), 88),
  pLine('p21', 'ヨーグルト', 'matsukiyo', d1(10), 128),
  pLine('p22', '牛乳', 'amazon', d1(8), 210, { goodsId: 'g2' }),
  pLine('p23', 'バター', 'amazon', d1(6), 298),
  pLine('p24', 'ジャム', 'aeon', d1(4), 280),
  pLine('p25', '醤油', 'aeon', d1(2), 248),
  pLine('p26', 'ティッシュ', 'matsukiyo', d1(22), 398),
  pLine('p27', '牛乳', 'aeon', d2(15), 176, { goodsId: 'g2' }),
  pLine('p28', '冷凍うどん', 'aeon', d2(12), 198),
  pLine('p29', 'りんご', 'amazon', d2(8), 198),
  pLine('p30', 'バナナ', 'aeon', d2(5), 128),
  pLine('p31', 'お茶', 'matsukiyo', d2(3), 98),
  pLine('p32', '乾電池', 'amazon', d2(1), 330),
  pLine('p33', '玉ねぎ', 'aeon', null, 100),
  pLine('p34', '洗剤', 'oldshop', d1(9), 420),
  pLine('p35', 'ぎゅうにゅう', 'aeon', d0(9), 220, { goodsId: 'g1', notation: 'ぎゅうにゅう1l' }),
];
const purchaseMany = mk([], { history: { version: 2, lines: purchaseLines, receipts: [], goods: purchaseGoods } });
async function openHistory(page) {
  await page.click('.tab >> text=マイページ');
  await page.locator('[data-testid="open-history"]').scrollIntoViewIfNeeded();
  await page.click('[data-testid="open-history"]');
  await page.waitForSelector('[data-testid="history-summary"]');
}
scenarios['38-history-view-empty'] = {
  data: mk([], { history: { version: 2, lines: [], receipts: [], goods: [] } }),
  run: openHistory,
};
scenarios['39-history-view-one'] = {
  data: mk([], { history: { version: 2, lines: [pLine('one', '牛乳', 'aeon', d0(3), 198, { goodsId: 'g2' })], receipts: [], goods: purchaseGoods } }),
  run: openHistory,
};
scenarios['40-history-view-many'] = {
  data: purchaseMany,
  viewport: { width: 390, height: 5600 },
  scale: 1,
  run: openHistory,
};
scenarios['41-history-view-filter'] = {
  data: purchaseMany,
  run: async (page) => {
    await openHistory(page);
    await page.locator('[data-testid="history-period"]').getByRole('button', { name: '先月', exact: true }).click();
    await page.locator('[data-testid="history-stores"]').getByRole('button', { name: 'イオン', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="history-condition"]')?.textContent?.includes('先月・イオン'));
  },
};
scenarios['42-history-view-item'] = {
  data: purchaseMany,
  run: async (page) => {
    await openHistory(page);
    await page.locator('[data-testid="purchase-row"]', { hasText: '牛乳' }).first().click();
    await page.waitForSelector('[data-testid="purchase-stats"]');
  },
};
scenarios['43-history-view-search'] = {
  data: purchaseMany,
  run: async (page) => {
    await openHistory(page);
    await page.fill('#history-query', '牛');
    await page.waitForFunction(() => document.querySelector('[data-testid="history-condition"]')?.textContent?.includes('「牛」'));
    await page.evaluate(() => { const m = document.querySelector('[data-scroll]'); if (m) m.scrollTop = 0; });
  },
};
scenarios['44-history-view-none'] = {
  data: purchaseMany,
  run: async (page) => {
    await openHistory(page);
    await page.fill('#history-query', 'ない品');
    await page.waitForSelector('[data-testid="history-reset"]');
  },
};

function assertSuggestCount(page) {
  return page.locator('#suggests .cand').count().then((count) => {
    if (count !== SUGGESTION_LIMIT) throw new Error(`候補は${SUGGESTION_LIMIT}件のはずが ${count}件`);
  });
}

for (const [name, sc] of Object.entries(scenarios)) {
  const ctx = await browser.newContext({ viewport: sc.viewport || { width: 390, height: 844 }, deviceScaleFactor: sc.scale || 3, locale: 'ja-JP' });
  const page = await ctx.newPage();
  if (sc.raw != null) {
    await page.addInitScript((raw) => { localStorage.setItem('kaimono-list-v1', raw); }, sc.raw);
  } else {
    await page.addInitScript((d) => { if (!localStorage.getItem('__seeded')) { localStorage.setItem('kaimono-list-v1', JSON.stringify(d)); localStorage.setItem('__seeded', '1'); } }, sc.data);
  }
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  // 起動は一覧タブ。今までの撮影は買い物タブから始める前提なので、指定が無ければ移る
  if (sc.startTab !== 'home') await page.click(`.tab[data-id="${sc.startTab || 'list'}"]`);
  if (sc.run) await sc.run(page);
  if (!sc.shotInRun) {
    await page.waitForTimeout(400);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
  }
  console.log('shot', name);
  await ctx.close();
}
await browser.close();
server.close();
