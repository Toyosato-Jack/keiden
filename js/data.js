// ゲームデータ：枠色・車両ロスター・コース
export const WAKU = [
  null,
  { name: '白', color: '#f4f4f4', text: '#111' },
  { name: '黒', color: '#1d1d1d', text: '#fff' },
  { name: '赤', color: '#e60012', text: '#fff' },
  { name: '青', color: '#0068b7', text: '#fff' },
  { name: '黄', color: '#ffd900', text: '#111' },
  { name: '緑', color: '#009944', text: '#fff' },
  { name: '橙', color: '#f39800', text: '#111' },
  { name: '桃', color: '#f5a3c7', text: '#111' },
];

export const FIELD_SIZE = 10;
// 10両立て：1〜6枠は1編成、7枠=7,8番 / 8枠=9,10番（JRA方式）
export function wakuOf(num) {
  if (num <= 6) return num;
  if (num <= 8) return 7;
  return 8;
}

// type: shinkansen / limited / commuter / metro / retro
export const ROSTER = [
  { id: 'hayate', name: 'ハヤテスカイ', model: 'E5系風 高速形', type: 'shinkansen', body: '#f2f4f5', stripe: '#1f9a5b', stripe2: '#e95295', roof: '#1f9a5b', top: 190, accel: 1.02, corner: 0.86, stamina: 0.75, burst: 0.55, aff: { office: 0, residential: 0, tunnel: 1, country: 1 } },
  { id: 'midori', name: 'ミドリノカゼ', model: 'E235系風 通勤形', type: 'commuter', body: '#c9ced2', stripe: '#3a9a3a', stripe2: '#9acd32', roof: '#9aa0a4', top: 146, accel: 1.58, corner: 1.16, stamina: 0.60, burst: 0.70, aff: { office: 1, residential: 1, tunnel: -1, country: 0 } },
  { id: 'inazuma', name: 'アカイイナズマ', model: '783系風 特急形', type: 'limited', body: '#f3f3f0', stripe: '#d7141e', stripe2: '#222', roof: '#bfbfbf', top: 170, accel: 1.28, corner: 1.00, stamina: 0.65, burst: 0.80, aff: { office: 0, residential: 0, tunnel: 0, country: 1 } },
  { id: 'arrow', name: 'ブルーアロー', model: 'N700S風 高速形', type: 'shinkansen', body: '#f6f7f9', stripe: '#1b3f9c', stripe2: '#3a6fd8', roof: '#e6e8ea', top: 195, accel: 0.98, corner: 0.84, stamina: 0.80, burst: 0.50, aff: { office: -1, residential: 0, tunnel: 0, country: 1 } },
  { id: 'thunder', name: 'イエローサンダー', model: '923形風 検測形', type: 'shinkansen', body: '#f3d21b', stripe: '#1b4fa0', stripe2: '#ffffff', roof: '#f3d21b', top: 186, accel: 1.05, corner: 0.88, stamina: 0.90, burst: 0.45, aff: { office: 0, residential: -1, tunnel: 1, country: 0 } },
  { id: 'orange', name: 'オレンジバレット', model: '201系風 通勤形', type: 'commuter', body: '#f07a1a', stripe: '#f07a1a', stripe2: '#e0631a', roof: '#8a8f93', top: 142, accel: 1.62, corner: 1.18, stamina: 0.55, burst: 0.75, aff: { office: 1, residential: 0, tunnel: 0, country: -1 } },
  { id: 'sakura', name: 'サクラライナー', model: '80000系風 特急形', type: 'limited', body: '#fbf3f5', stripe: '#e8608f', stripe2: '#9c2a52', roof: '#d9d9d9', top: 168, accel: 1.30, corner: 1.02, stamina: 0.70, burst: 0.70, aff: { office: 0, residential: 1, tunnel: 0, country: 0 } },
  { id: 'meteor', name: 'シルバーメテオ', model: '13000系風 地下鉄形', type: 'metro', body: '#cfd4d8', stripe: '#9b7cb6', stripe2: '#5a3f7a', roof: '#a8adb1', top: 138, accel: 1.66, corner: 1.26, stamina: 0.65, burst: 0.60, aff: { office: 1, residential: 0, tunnel: 1, country: -1 } },
  { id: 'kurogane', name: 'クロガネ号', model: 'D51風 レトロ電車', type: 'retro', body: '#24262a', stripe: '#c9a646', stripe2: '#8b0000', roof: '#18191b', top: 158, accel: 1.22, corner: 1.05, stamina: 0.95, burst: 0.40, aff: { office: 0, residential: 0, tunnel: 1, country: 1 } },
  { id: 'komachi', name: 'コマチルージュ', model: 'E6系風 高速形', type: 'shinkansen', body: '#c8102e', stripe: '#ffffff', stripe2: '#9ea3a8', roof: '#c8102e', top: 188, accel: 1.06, corner: 0.90, stamina: 0.70, burst: 0.65, aff: { office: 0, residential: 0, tunnel: 0, country: 1 } },
  { id: 'murasaki', name: 'ムラサキノユメ', model: '50000形風 特急形', type: 'limited', body: '#e9e6ee', stripe: '#6b3fa0', stripe2: '#c3a6e6', roof: '#cfcfd6', top: 172, accel: 1.24, corner: 0.98, stamina: 0.75, burst: 0.60, aff: { office: 1, residential: 0, tunnel: -1, country: 0 } },
  { id: 'uguisu', name: 'ウグイスマル', model: 'E231系風 通勤形', type: 'commuter', body: '#c7ccd0', stripe: '#9acd32', stripe2: '#5b8a2a', roof: '#9da2a6', top: 145, accel: 1.60, corner: 1.15, stamina: 0.70, burst: 0.65, aff: { office: 1, residential: 1, tunnel: 0, country: -1 } },
  { id: 'aozora', name: 'アオゾラトレイン', model: '209系風 通勤形', type: 'commuter', body: '#c5cacf', stripe: '#16a6e0', stripe2: '#0c6fa0', roof: '#9ea3a7', top: 147, accel: 1.55, corner: 1.14, stamina: 0.75, burst: 0.55, aff: { office: 0, residential: 1, tunnel: 0, country: 0 } },
  { id: 'gold', name: 'ゴールドラッシュ', model: '70000系風 特急形', type: 'limited', body: '#1c1c1e', stripe: '#d4a531', stripe2: '#f5d77a', roof: '#2a2a2c', top: 174, accel: 1.22, corner: 0.97, stamina: 0.60, burst: 0.90, aff: { office: 1, residential: -1, tunnel: 0, country: 0 } },
  { id: 'yamabiko', name: 'ヤマビコ', model: '485系風 国鉄特急形', type: 'retro', body: '#efe3c3', stripe: '#b3123b', stripe2: '#b3123b', roof: '#bfb7a3', top: 160, accel: 1.20, corner: 1.06, stamina: 0.90, burst: 0.50, aff: { office: -1, residential: 0, tunnel: 1, country: 1 } },
  { id: 'nighthawk', name: 'ナイトホーク', model: 'E7系風 高速形', type: 'shinkansen', body: '#eef0f2', stripe: '#1a2a5e', stripe2: '#b88a3e', roof: '#1a2a5e', top: 192, accel: 1.00, corner: 0.87, stamina: 0.80, burst: 0.60, aff: { office: 0, residential: 0, tunnel: 1, country: 0 } },
];

// コース定義（座標はメートル）。進行方向は点の並び順。
export const COURSES = [
  {
    id: 'office', name: 'オフィス街', theme: 'office',
    raceNames: ['丸の内ビジネスカップ', '摩天楼ステークス', 'サラリーマン記念', '定時退社賞'],
    desc: '高層ビルの谷間を駆け抜けるテクニカルコース。カーブが多く加速力が鍵。',
    points: [[-650, -180], [-300, -260], [100, -260], [500, -240], [720, -80], [700, 160], [520, 280], [260, 260], [80, 150], [-120, 250], [-420, 290], [-660, 180], [-760, 0]],
    startAt: [-100, -262],
    stations: [
      { name: '中央ターミナル', en: 'CHUO TERMINAL', start: true },
      { name: '虎ノ門ヒルズ前', en: 'TORANOMON', frac: 0.37 },
      { name: '新都心', en: 'SHINTOSHIN', frac: 0.64 },
      { name: '汐留ベイ', en: 'SHIODOME BAY', frac: 0.87 },
    ],
    tunnels: [{ f0: 0.47, f1: 0.535, kind: 'underpass' }],
  },
  {
    id: 'residential', name: '住宅地', theme: 'residential',
    raceNames: ['ニュータウン賞', '桜並木ステークス', 'ベッドタウン杯', 'マイホーム記念'],
    desc: '閑静な住宅街を周回。緩やかなカーブと長い直線で総合力勝負。',
    points: [[-700, -100], [-500, -330], [-150, -380], [200, -300], [450, -380], [720, -250], [760, 50], [560, 300], [250, 330], [0, 200], [-250, 330], [-560, 300]],
    startAt: [-330, -360],
    stations: [
      { name: '桜ヶ丘中央', en: 'SAKURAGAOKA', start: true },
      { name: 'つつじ台', en: 'TSUTSUJIDAI', frac: 0.30 },
      { name: '緑町', en: 'MIDORICHO', frac: 0.47 },
      { name: '光が丘', en: 'HIKARIGAOKA', frac: 0.81 },
    ],
    tunnels: [],
  },
  {
    id: 'tunnel', name: 'トンネル', theme: 'tunnel',
    raceNames: ['峠越えステークス', '暗闇グランプリ', '山岳隧道記念', 'トンネルダービー'],
    desc: '山岳地帯の長大トンネルが連続。スタミナとトンネル適性が問われる。',
    points: [[-800, 0], [-650, -300], [-300, -420], [50, -330], [350, -450], [700, -350], [850, -50], [700, 250], [400, 380], [100, 280], [-200, 420], [-550, 330]],
    startAt: [-120, -380],
    stations: [
      { name: '山麓', en: 'SANROKU', start: true },
      { name: '峠ノ湯', en: 'TOUGENOYU', frac: 0.33 },
      { name: '奥谷', en: 'OKUTANI', frac: 0.66 },
      { name: '霧ヶ峰口', en: 'KIRIGAMINE-GUCHI', frac: 0.88 },
    ],
    tunnels: [{ f0: 0.11, f1: 0.22 }, { f0: 0.42, f1: 0.55 }, { f0: 0.73, f1: 0.81 }],
  },
  {
    id: 'country', name: '田舎', theme: 'country',
    raceNames: ['田園ステークス', '黄金の稲穂賞', 'ふるさと記念', 'あぜ道グランプリ'],
    desc: '見渡す限りの田園地帯。長い直線でトップスピードが活きる高速コース。',
    points: [[-850, -200], [-500, -350], [0, -370], [500, -350], [850, -200], [900, 100], [650, 330], [200, 360], [-300, 350], [-700, 300], [-900, 100]],
    startAt: [-250, -365],
    stations: [
      { name: '田中', en: 'TANAKA', start: true },
      { name: '稲穂', en: 'INAHO', frac: 0.17 },
      { name: '上ノ原', en: 'KAMINOHARA', frac: 0.55 },
      { name: 'かかし前', en: 'KAKASHIMAE', frac: 0.80 },
    ],
    tunnels: [{ f0: 0.34, f1: 0.42 }],
  },
];

export const WEATHERS = [
  { id: 'sunny', name: '晴', cond: '良', grip: 1.0, w: 5 },
  { id: 'cloudy', name: '曇', cond: '良', grip: 0.98, w: 3 },
  { id: 'drizzle', name: '小雨', cond: '稍重', grip: 0.93, w: 2 },
  { id: 'rain', name: '雨', cond: '重', grip: 0.88, w: 1 },
];
