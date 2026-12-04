/* ==========================================================
   钓鱼寿司店 · 数据表
   128 种鱼 / 10 个品级 / 菜谱生成规则
   ==========================================================
   本文件只放静态数据与纯函数，不含任何运行时状态。
   改动任何数值前请先读 DESIGN.md §11 经济模型。
   ========================================================== */

/* ----------------------------------------------------------
   形态
   s 寿司 ×1.0 / k 刺身 ×1.25 / g 炙烤 ×0.9
   ---------------------------------------------------------- */
const FORM = {
  s: { name: '寿司', coef: 1.00, prefix: '',     suffix: '寿司' },
  k: { name: '刺身', coef: 1.25, prefix: '',     suffix: '刺身' },
  g: { name: '炙烤', coef: 0.90, prefix: '炙烤', suffix: '' },
};

/* ----------------------------------------------------------
   品级
   price     每份基准售价
   portions  一条鱼的出肉区间（份）
   sameRate  该品级鱼竿钓到同品级的概率
   ---------------------------------------------------------- */
const TIERS = [
  {
    id: 1, key: 'iron', name: '黑铁', color: '#6b7280',
    price: 40, portions: [1, 2], sameRate: 0.900,
    species: [
      { n: '沙丁鱼',   kg: [0.05, 0.30], f: 'g' },
      { n: '秋刀鱼',   kg: [0.10, 0.40], f: 'g' },
      { n: '竹荚鱼',   kg: [0.15, 0.90], f: 's' },
      { n: '小黄鱼',   kg: [0.10, 0.50], f: 'g' },
      { n: '带鱼',     kg: [0.30, 1.50], f: 'g' },
      { n: '鲳鱼',     kg: [0.30, 1.20], f: 'g' },
      { n: '鲱鱼',     kg: [0.10, 0.50], f: 's' },
      { n: '鳀鱼',     kg: [0.02, 0.15], f: 's' },
      { n: '多春鱼',   kg: [0.05, 0.20], f: 'g' },
      { n: '沙尖鱼',   kg: [0.05, 0.25], f: 'g' },
      { n: '梭鱼',     kg: [0.50, 2.50], f: 's' },
      { n: '龙头鱼',   kg: [0.10, 0.40], f: 'g' },
      { n: '舌鳎',     kg: [0.20, 0.80], f: 'g' },
      { n: '鳓鱼',     kg: [0.30, 1.00], f: 's' },
      { n: '黄鲫',     kg: [0.05, 0.20], f: 'g' },
      { n: '青鳞鱼',   kg: [0.04, 0.15], f: 's' },
      { n: '海鲶',     kg: [0.50, 2.00], f: 'g' },
      { n: '虾虎鱼',   kg: [0.02, 0.12], f: 's' },
      { n: '六线鱼',   kg: [0.20, 0.90], f: 'k' },
      { n: '海鲫鱼',   kg: [0.10, 0.35], f: 'g' },
      { n: '蓝圆鲹',   kg: [0.20, 0.80], f: 's' },
      { n: '白姑鱼',   kg: [0.15, 0.60], f: 'g' },
      { n: '黄姑鱼',   kg: [0.20, 0.80], f: 's' },
      { n: '梅童鱼',   kg: [0.05, 0.20], f: 'g' },
      { n: '绿鳍鱼',   kg: [0.30, 1.20], f: 'k' },
      { n: '鲬鱼',     kg: [0.20, 1.00], f: 'g' },
      { n: '鲻鱼',     kg: [0.40, 1.80], f: 'k' },
      { n: '银鱼',     kg: [0.005, 0.03], f: 's' },
      { n: '玉筋鱼',   kg: [0.01, 0.05], f: 'g' },
      { n: '斑鰶',     kg: [0.10, 0.40], f: 's' },
    ],
  },
  {
    id: 2, key: 'bronze', name: '青铜', color: '#b06a3b',
    price: 85, portions: [2, 3], sameRate: 0.450,
    species: [
      { n: '鲭鱼',       kg: [0.40, 1.80], f: 'g' },
      { n: '真鲷',       kg: [0.50, 3.00], f: 'k' },
      { n: '鲈鱼',       kg: [0.50, 3.50], f: 'k' },
      { n: '比目鱼',     kg: [0.30, 2.50], f: 'k' },
      { n: '黑鲷',       kg: [0.40, 2.20], f: 's' },
      { n: '黄鳍鲷',     kg: [0.30, 1.80], f: 's' },
      { n: '石斑鱼',     kg: [0.50, 3.00], f: 'g' },
      { n: '牙鲆',       kg: [0.50, 4.00], f: 'k' },
      { n: '鲽鱼',       kg: [0.30, 2.00], f: 'g' },
      { n: '红友鱼',     kg: [0.80, 4.00], f: 'k' },
      { n: '黄鸡鱼',     kg: [0.30, 1.50], f: 's' },
      { n: '金线鱼',     kg: [0.20, 1.00], f: 'g' },
      { n: '二长棘鲷',   kg: [0.30, 1.50], f: 's' },
      { n: '平鲷',       kg: [0.30, 1.40], f: 'k' },
      { n: '黑鲪',       kg: [0.30, 1.60], f: 'g' },
      { n: '许氏平鲉',   kg: [0.40, 2.00], f: 'k' },
      { n: '星鳗',       kg: [0.30, 1.80], f: 'g' },
      { n: '海鳗',       kg: [0.50, 3.00], f: 'g' },
      { n: '枪乌贼',     kg: [0.20, 1.20], f: 'k' },
      { n: '章鱼',       kg: [0.30, 2.00], f: 'k' },
      { n: '鲯鳅',       kg: [0.60, 3.00], f: 'g' },
      { n: '蓝点马鲛',   kg: [0.50, 2.50], f: 'g' },
      { n: '黄条鰤',     kg: [0.80, 4.50], f: 'k' },
      { n: '红鳍笛鲷',   kg: [0.50, 2.50], f: 'k' },
    ],
  },
  {
    id: 3, key: 'silver', name: '白银', color: '#b8c4d0',
    price: 170, portions: [3, 5], sameRate: 0.320,
    species: [
      { n: '三文鱼',       kg: [2.0, 8.0],  f: 'k' },
      { n: '鰤鱼',         kg: [2.5, 10.0], f: 'k' },
      { n: '真鲷',         kg: [2.5, 8.0],  f: 'k' },
      { n: '石斑鱼',       kg: [3.0, 12.0], f: 'k' },
      { n: '青甘鱼',       kg: [3.0, 12.0], f: 'k' },
      { n: '油甘鱼',       kg: [2.5, 9.0],  f: 'k' },
      { n: '马鲛鱼',       kg: [2.0, 7.0],  f: 'g' },
      { n: '军曹鱼',       kg: [3.0, 12.0], f: 'g' },
      { n: '鬼头刀',       kg: [3.0, 15.0], f: 'g' },
      { n: '红甘',         kg: [3.0, 13.0], f: 'k' },
      { n: '金目鲷',       kg: [1.5, 6.0],  f: 'k' },
      { n: '石鲈',         kg: [2.0, 6.0],  f: 's' },
      { n: '胡椒鲷',       kg: [2.0, 7.0],  f: 'k' },
      { n: '龙胆石斑',     kg: [4.0, 15.0], f: 'k' },
      { n: '老虎斑',       kg: [3.0, 10.0], f: 'g' },
      { n: '东星斑',       kg: [2.0, 8.0],  f: 'k' },
      { n: '海鲡',         kg: [3.0, 14.0], f: 'k' },
      { n: '虱目鱼',       kg: [1.0, 4.0],  f: 'g' },
      { n: '大眼鲷',       kg: [1.0, 4.5],  f: 'k' },
    ],
  },
  {
    id: 4, key: 'gold', name: '黄金', color: '#e0b83c',
    price: 340, portions: [5, 8], sameRate: 0.260,
    species: [
      { n: '黄鳍金枪鱼',   kg: [8, 35],  f: 'k' },
      { n: '鬼头刀',       kg: [10, 30], f: 'g' },
      { n: '军曹鱼',       kg: [10, 40], f: 'k' },
      { n: '大眼金枪鱼',   kg: [10, 30], f: 'k' },
      { n: '鲣鱼',         kg: [5, 20],  f: 'g' },
      { n: '旗鱼',         kg: [20, 50], f: 'k' },
      { n: '剑鱼',         kg: [25, 60], f: 'g' },
      { n: '鲯鳅',         kg: [8, 25],  f: 'g' },
      { n: '蓝鳍金枪鱼',   kg: [15, 40], f: 'k' },
      { n: '巨石斑',       kg: [15, 50], f: 'k' },
      { n: '龙胆石斑',     kg: [15, 45], f: 'k' },
      { n: '红斑',         kg: [8, 30],  f: 'g' },
      { n: '苏眉鱼',       kg: [10, 40], f: 'k' },
      { n: '海鲡',         kg: [12, 40], f: 'k' },
      { n: '白枪鱼',       kg: [20, 45], f: 'g' },
    ],
  },
  {
    id: 5, key: 'platinum', name: '铂金', color: '#8fd4d0',
    price: 700, portions: [8, 13], sameRate: 0.220,
    species: [
      { n: '大目金枪鱼',   kg: [30, 120],  f: 'k' },
      { n: '旗鱼',         kg: [40, 120],  f: 'k' },
      { n: '剑鱼',         kg: [50, 150],  f: 'g' },
      { n: '蓝马林鱼',     kg: [60, 180],  f: 'k' },
      { n: '黄鳍金枪鱼',   kg: [35, 100],  f: 'k' },
      { n: '蓝鳍金枪鱼',   kg: [40, 120],  f: 'k' },
      { n: '巨型石斑',     kg: [50, 180],  f: 'k' },
      { n: '龙趸',         kg: [40, 150],  f: 'k' },
      { n: '苏眉鱼',       kg: [30, 90],   f: 'k' },
      { n: '大西洋马林鱼', kg: [60, 200],  f: 'k' },
      { n: '白枪鱼',       kg: [40, 110],  f: 'g' },
      { n: '黑枪鱼',       kg: [50, 140],  f: 'g' },
    ],
  },
  {
    id: 6, key: 'jade', name: '翡翠', color: '#35b87a',
    price: 1400, portions: [13, 20], sameRate: 0.190,
    species: [
      { n: '蓝鳍金枪鱼',   kg: [100, 350], f: 'k' },
      { n: '巨型石斑',     kg: [80, 300],  f: 'k' },
      { n: '皇带鱼',       kg: [60, 200],  f: 'k' },
      { n: '大眼金枪鱼',   kg: [80, 200],  f: 'k' },
      { n: '太平洋蓝马林', kg: [100, 300], f: 'g' },
      { n: '黑枪鱼',       kg: [90, 250],  f: 'g' },
      { n: '大魟鱼',       kg: [80, 250],  f: 'g' },
      { n: '翻车鱼',       kg: [100, 400], f: 'k' },
      { n: '巨型鲹',       kg: [50, 180],  f: 'g' },
    ],
  },
  {
    id: 7, key: 'diamond', name: '钻石', color: '#6fa8ff',
    price: 3000, portions: [20, 30], sameRate: 0.170,
    species: [
      { n: '大白鲨',       kg: [500, 1500], f: 'g' },
      { n: '虎鲨',         kg: [300, 900],  f: 'g' },
      { n: '巨型乌贼',     kg: [200, 600],  f: 'k' },
      { n: '大王乌贼',     kg: [300, 900],  f: 'k' },
      { n: '锤头鲨',       kg: [200, 600],  f: 'g' },
      { n: '灰鲭鲨',       kg: [150, 500],  f: 'g' },
      { n: '巨口鲨',       kg: [400, 1200], f: 'k' },
    ],
  },
  {
    id: 8, key: 'master', name: '大师', color: '#b47bff',
    price: 6500, portions: [30, 45], sameRate: 0.160,
    species: [
      { n: '虎鲸',           kg: [3000, 6000],  f: 'k' },
      { n: '双吻前口蝠鲼',   kg: [1000, 3000],  f: 'k' },
      { n: '象鮫',           kg: [600, 1800],   f: 'g' },
      { n: '姥鲨',           kg: [3000, 6000],  f: 'k' },
      { n: '鲸鲨',           kg: [5000, 12000], f: 'k' },
    ],
  },
  {
    id: 9, key: 'grandmaster', name: '宗师', color: '#ff7f50',
    price: 14000, portions: [45, 70], sameRate: 0.155,
    species: [
      { n: '抹香鲸',       kg: [15000, 45000], f: 'k' },
      { n: '鲸鲨',         kg: [10000, 20000], f: 'k' },
      { n: '座头鲸',       kg: [25000, 40000], f: 'k' },
      { n: '大王酸浆鱿',   kg: [400, 500],     f: 'k' },
    ],
  },
  {
    id: 10, key: 'king', name: '王者', color: '#ff4d6d',
    price: 30000, portions: [80, 120], sameRate: 0.150,
    species: [
      { n: '蓝鲸',     kg: [80000, 150000], f: 'k' },
      { n: '长须鲸',   kg: [40000, 70000],  f: 'k' },
      { n: '弓头鲸',   kg: [60000, 100000], f: 'k' },
    ],
  },
];

/* ----------------------------------------------------------
   鱼竿
   ---------------------------------------------------------- */
const RODS = [
  { tier: 1,  name: '黑铁鱼竿', upgradeFish: 2,  upgradeCoins: 4000,    next: 2 },
  { tier: 2,  name: '青铜鱼竿', upgradeFish: 8,  upgradeCoins: 7000,    next: 3 },
  { tier: 3,  name: '白银鱼竿', upgradeFish: 9,  upgradeCoins: 18000,   next: 4 },
  { tier: 4,  name: '黄金鱼竿', upgradeFish: 10, upgradeCoins: 40000,   next: 5 },
  { tier: 5,  name: '铂金鱼竿', upgradeFish: 11, upgradeCoins: 95000,   next: 6 },
  { tier: 6,  name: '翡翠鱼竿', upgradeFish: 14, upgradeCoins: 190000,  next: 7 },
  { tier: 7,  name: '钻石鱼竿', upgradeFish: 14, upgradeCoins: 470000,  next: 8 },
  { tier: 8,  name: '大师鱼竿', upgradeFish: 16, upgradeCoins: 1000000, next: 9 },
  { tier: 9,  name: '宗师鱼竿', upgradeFish: 18, upgradeCoins: 2400000, next: 10 },
  { tier: 10, name: '王者鱼竿', upgradeFish: 0,  upgradeCoins: 0,       next: 0 },
];

/* ----------------------------------------------------------
   店铺等级
   ---------------------------------------------------------- */
const SHOPS = [
  { level: 1, name: '小店', rodTier: 1,  seats: 4, menuSlots: 3, staffSlots: 0, hallSlots: 0, kitchenSlots: 0 },
  { level: 2, name: '食堂', rodTier: 3,  seats: 5, menuSlots: 4, staffSlots: 1, hallSlots: 1, kitchenSlots: 0 },
  { level: 3, name: '名店', rodTier: 5,  seats: 6, menuSlots: 5, staffSlots: 2, hallSlots: 1, kitchenSlots: 1 },
  { level: 4, name: '老铺', rodTier: 8,  seats: 7, menuSlots: 6, staffSlots: 3, hallSlots: 2, kitchenSlots: 1 },
  { level: 5, name: '传奇', rodTier: 10, seats: 8, menuSlots: 8, staffSlots: 4, hallSlots: 2, kitchenSlots: 2 },
];

/* ----------------------------------------------------------
   营业时长
   ---------------------------------------------------------- */
const HOURS = [
  { level: 0, seconds: 60,  guests: 24, price: 0 },
  { level: 1, seconds: 75,  guests: 30, price: 6000 },
  { level: 2, seconds: 90,  guests: 36, price: 15000 },
  { level: 3, seconds: 105, guests: 42, price: 35000 },
  { level: 4, seconds: 120, guests: 48, price: 80000 },
  { level: 5, seconds: 135, guests: 54, price: 250000 },
  { level: 6, seconds: 150, guests: 60, price: 800000 },
];

/* ----------------------------------------------------------
   厨艺对决
   ---------------------------------------------------------- */
const BATTLES = [
  { toShop: 3, rival: '铁火师傅 佐藤', signature: '金枪鱼赤身', fee: 5000,   target: 2800 },
  { toShop: 4, rival: '银座浪人 黑川', signature: '海胆军舰',   fee: 20000,  target: 11000 },
  { toShop: 5, rival: '传说之刀 玲子', signature: '星鳗押寿司', fee: 100000, target: 48000 },
];

/* ----------------------------------------------------------
   员工
   ---------------------------------------------------------- */
const STAFF_NAMES = [
  '阿梅', '小林', '大熊', '阿静', '老周', '小满', '阿健', '琴姐',
  '小野', '阿海', '胖虎', '李婶', '阿福', '小夏', '老韩', '阿珍',
];

const STAFF_SKILLS = [
  { key: 'wasabi',  name: '芥末', desc: '自动补芥末' },
  { key: 'clean',   name: '清洁', desc: '自动擦桌' },
  { key: 'serve',   name: '传菜', desc: '自动上菜' },
  { key: 'cook',    name: '料理高手', desc: '出肉份数 +10%' },
];

const STAFF_HIRE_PRICE = { 1: 3000, 2: 15000, 3: 60000, 4: 250000, 5: 1000000 };

/* ==========================================================
   纯函数
   ========================================================== */

const TIER_BY_ID = {};
TIERS.forEach(t => { TIER_BY_ID[t.id] = t; });

/* 展开成 128 条扁平鱼表，带稳定 id */
const FISH = [];
TIERS.forEach(tier => {
  tier.species.forEach((sp, i) => {
    FISH.push({
      id: 'T' + tier.id + '-' + (i + 1),
      tier: tier.id,
      name: sp.n,
      kg: sp.kg,
      form: sp.f,
      dish: dishName(sp.n, sp.f),
      price: Math.round(tier.price * FORM[sp.f].coef),
      portions: tier.portions,
    });
  });
});

function dishName(name, form) {
  const f = FORM[form];
  return f.prefix + name + f.suffix;
}

/** 某品级在某鱼竿下的同品级概率 */
function sameRate(rodTier) {
  return TIER_BY_ID[rodTier].sameRate;
}

/** 鱼竿可钓的品级区间 */
function catchRange(rodTier) {
  return {
    min: 1,
    max: Math.min(10, rodTier + 2),
  };
}

/**
 * 品级概率表
 * 返回数组：[{ tier, p }]，长度最多 10，按 p 降序
 */
function tierWeights(rodTier) {
  // 黑铁竿是唯一例外：固定 90 / 8 / 2，不参与递减序列
  if (rodTier === 1) {
    return [
      { tier: 1, p: 0.90 },
      { tier: 2, p: 0.08 },
      { tier: 3, p: 0.02 },
    ];
  }

  const range = catchRange(rodTier);
  const p0 = sameRate(rodTier);

  // 可钓的其他档位
  const others = [];
  for (let t = range.min; t <= range.max; t++) {
    if (t === rodTier) continue;
    const d = t - rodTier;
    let w;
    if (d === 1) w = 0.90;
    else if (d === 2) w = 0.45;
    else if (d === -1) w = 1.00;
    else w = Math.pow(0.88, Math.abs(d) - 1);
    others.push({ tier: t, w });
  }

  const sum = others.reduce((a, b) => a + b.w, 0);
  const rest = 1 - p0;

  const out = others.map(o => ({ tier: o.tier, p: rest * o.w / sum }));
  out.push({ tier: rodTier, p: p0 });
  out.sort((a, b) => b.p - a.p);
  return out;
}

/** 按概率表抽一个品级 */
function rollTier(rodTier, forceSame) {
  if (forceSame) return rodTier;
  const table = tierWeights(rodTier);
  let r = Math.random();
  for (const row of table) {
    r -= row.p;
    if (r <= 0) return row.tier;
  }
  return rodTier;
}

/** 某品级里的全部鱼 */
function fishesOfTier(tier) {
  return FISH.filter(f => f.tier === tier);
}

/** 体重归一化 0~1 */
function weightNorm(fish, kg) {
  const [lo, hi] = fish.kg;
  return Math.max(0, Math.min(1, (kg - lo) / (hi - lo)));
}

/** 实际出肉份数 */
function portionsOf(fish, kg) {
  const norm = weightNorm(fish, kg);
  const base = (fish.portions[0] + fish.portions[1]) / 2;
  return Math.round(base * (0.7 + 0.6 * norm));
}

/** 区间内随机体重，保留两位 */
function rollKg(fish) {
  const [lo, hi] = fish.kg;
  return Math.round((lo + Math.random() * (hi - lo)) * 100) / 100;
}

/* ----------------------------------------------------------
   自检：数据表完整性
   ---------------------------------------------------------- */
function validateData() {
  const errs = [];
  const expect = { 1: 30, 2: 24, 3: 19, 4: 15, 5: 12, 6: 9, 7: 7, 8: 5, 9: 4, 10: 3 };

  TIERS.forEach(t => {
    if (t.species.length !== expect[t.id]) {
      errs.push(`品级 ${t.name} 应有 ${expect[t.id]} 种，实际 ${t.species.length}`);
    }
    if (t.species.length === 0) errs.push(`品级 ${t.name} 为空`);
  });

  if (FISH.length !== 128) errs.push(`总鱼数应为 128，实际 ${FISH.length}`);

  // 概率和为 1
  for (let r = 1; r <= 10; r++) {
    const sum = tierWeights(r).reduce((a, b) => a + b.p, 0);
    if (Math.abs(sum - 1) > 1e-6) errs.push(`鱼竿 ${r} 概率和 = ${sum.toFixed(4)}`);
  }

  // 同品级概率必须最高
  for (let r = 2; r <= 10; r++) {
    const table = tierWeights(r);
    const top = table[0];
    if (top.tier !== r) errs.push(`鱼竿 ${r} 最高概率不是同品级（${top.tier} 更强）`);
  }

  return errs;
}
