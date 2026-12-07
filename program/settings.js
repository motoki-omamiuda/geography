// 設定値をまとめた場所。数値はここで名前を付けてから使い、ほかのファイルに直接書かない。

/** 赤道の長さ(m)。メルカトル座標 1 単位あたりの長さの基準。 */
export const EARTH_CIRCUMFERENCE_M = 40075016.686;

/** 描画と録画の解像度・画角 */
export const VIEW = {
  WIDTH: 1920,
  HEIGHT: 1080,
  FOV_DEG: 30,          // 縦の画角
  NEAR: 0.01,           // 注視点までの距離を 1 とした描画座標での近い面
  FAR: 40,              // 同じく遠い面
  CANVAS_MARGIN_PX: 24, // 画面上でキャンバスの周りに空ける余白
  MIN_CSS_SCALE: 0.05,
  MAX_FRAME_DT_S: 0.1,  // 1フレームの経過時間の上限(タブ復帰時の飛びを防ぐ)
  // 操作中に描く解像度の倍率。GPU が無い環境では描画が重いので下げる(書き出しは常に WIDTH×HEIGHT)
  PREVIEW_SCALE: 0.5,
};

/**
 * 描く地域。範囲の中のデータは最初に一度だけ下ごしらえ(ブラウザの保存領域に取り込み)し、以降は通信を待たずに描く。
 * 範囲はその都度相談して書き換える。範囲を変えたら CACHE_NAME も変える(古いデータと混ぜないため)。
 */
export const REGION = {
  NAME: '国立市 半径30km',
  CENTER: { lat: 35.6839, lon: 139.4414 },   // 国立市役所付近
  RADIUS_KM: 30,
  CONTEXT_KM: 30,            // 範囲の外にも、この幅だけ粗い地形を描いて背景にする
  OUTSIDE_MAX_ZOOM: 10,      // 範囲の外はこのズームまでしか細かくしない(軽さのため)
  CACHE_NAME: 'terrain3d-kunitachi-r30-v1',
  PREFETCH_PARALLEL: 6,      // 下ごしらえで同時に取得する数(配信元に負担をかけすぎない)
};

/** 国土地理院 標高タイル(DEM10B PNG) */
export const DEM = {
  URL: 'https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png',
  MIN_ZOOM: 5,
  MAX_ZOOM: 14,
  TILE_PX: 256,
  NO_DATA: 2 ** 23,          // 無効値 (R,G,B) = (128,0,0)
  SIGN_OFFSET: 2 ** 24,      // 負の標高の補正
  UNIT_M: 0.01,              // 1 段階あたりの標高(m)
  SEA_LEVEL_M: 0.05,         // これ以下を海として塗る
};

/** OpenFreeMap(OpenStreetMap のベクトルタイル) */
export const OSM = {
  TILEJSON_URL: 'https://tiles.openfreemap.org/planet',
  MAX_ZOOM: 14,
  LAYERS: {
    LANDCOVER: 'landcover', LANDUSE: 'landuse', PARK: 'park', WATER: 'water', WATERWAY: 'waterway',
    TRANSPORTATION: 'transportation', AEROWAY: 'aeroway', BUILDING: 'building',
  },
};

/**
 * 地形の表面に描き込む地図(タイルごとに1枚の画像)。
 * 色は CSS の色、幅は実際の幅(m)。遠くで消えないよう、画素での最小幅も持つ。
 */
export const SURFACE = {
  PX_DETAIL: 512,            // 細かいタイル(DETAIL_FROM_ZOOM 以上)の画素数
  PX_COARSE: 256,
  DETAIL_FROM_ZOOM: 13,
  BUILDING_FOOTPRINT_FROM_ZOOM: 13,   // 建物の形を表面に描くズーム(立体が出る前の見た目)
  // 緑・土地の種類(OpenMapTiles の class)ごとの色。書いていない種類は描かない
  LANDCOVER: {
    grass: 'rgba(196,226,160,0.75)', wood: 'rgba(150,196,128,0.85)', farmland: 'rgba(232,236,190,0.7)',
    wetland: 'rgba(200,226,214,0.7)', sand: 'rgba(240,230,190,0.8)', rock: 'rgba(214,208,200,0.7)',
    ice: 'rgba(245,248,252,0.9)',
  },
  LANDUSE: {
    residential: 'rgba(222,216,208,0.4)',
    commercial: 'rgba(240,214,214,0.45)', retail: 'rgba(240,214,214,0.45)', industrial: 'rgba(228,216,232,0.45)',
    railway: 'rgba(222,216,220,0.45)', school: 'rgba(245,234,200,0.6)', university: 'rgba(245,234,200,0.6)',
    college: 'rgba(245,234,200,0.6)', hospital: 'rgba(248,220,220,0.6)', cemetery: 'rgba(200,220,190,0.7)',
    pitch: 'rgba(170,220,160,0.8)', stadium: 'rgba(200,230,190,0.6)', playground: 'rgba(200,236,200,0.7)',
  },
  PARK: 'rgba(186,224,160,0.7)',
  AEROWAY: 'rgba(214,210,220,0.9)',
  BUILDING_FOOTPRINT: 'rgba(214,206,198,0.9)',
  // 道路: 種類ごとの幅(m)・最小幅(画素)・描き始めるズーム・塗り・縁取り。描く順は下の ROAD_ORDER(後ほど上)
  // 引いた視点で細い道まで描くと地図が道路で埋まるため、細い道ほど拡大してから描く
  ROAD: {
    motorway: { WIDTH_M: 24, MIN_PX: 1.2, MIN_ZOOM: 8, FILL: '#f5b37a', CASING: '#c98552' },
    trunk: { WIDTH_M: 20, MIN_PX: 1.0, MIN_ZOOM: 9, FILL: '#f9cf8a', CASING: '#c9a060' },
    primary: { WIDTH_M: 16, MIN_PX: 0.9, MIN_ZOOM: 10, FILL: '#fde3a0', CASING: '#c8b07a' },
    secondary: { WIDTH_M: 13, MIN_PX: 0.8, MIN_ZOOM: 11, FILL: '#fff3b8', CASING: '#c8bc8a' },
    tertiary: { WIDTH_M: 11, MIN_PX: 0.7, MIN_ZOOM: 12, FILL: '#ffffff', CASING: '#cbc4b8' },
    minor: { WIDTH_M: 7, MIN_PX: 0.5, MIN_ZOOM: 13, FILL: '#ffffff', CASING: '#d4cec4' },
    service: { WIDTH_M: 4, MIN_PX: 0.4, MIN_ZOOM: 14, FILL: '#ffffff', CASING: '#d8d2c8' },
    track: { WIDTH_M: 3, MIN_PX: 0.4, MIN_ZOOM: 13, FILL: '#e6d8b8', CASING: null },
    path: { WIDTH_M: 1.5, MIN_PX: 0.4, MIN_ZOOM: 14, FILL: '#d9c7a8', CASING: null },
  },
  ROAD_ORDER: ['path', 'track', 'service', 'minor', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'],
  ROAD_CASING_RATIO: 1.35,   // 縁取りの幅 = 道路の幅 × この値
  // 線路: 灰色の線に白い破線を重ねる(地図でよくある描き方)
  RAIL: {
    CLASSES: ['rail', 'transit'],
    WIDTH_M: 5, MIN_PX: 1.0, MIN_ZOOM: 9, COLOR: '#8c8c8c',
    DASH_COLOR: '#ffffff', DASH_WIDTH_RATIO: 0.45, DASH_M: 25,
  },
  // 河川: 種類ごとの幅(m)と最小幅(画素)
  WATERWAY: {
    WIDTH_M: { river: 40, canal: 20, stream: 6, drain: 3, ditch: 2 },
    DEFAULT_WIDTH_M: 4,
    MIN_PX: { river: 1.6, canal: 1.2 },
    DEFAULT_MIN_PX: 0.8,
  },
  SKIP_BRUNNEL: 'tunnel',    // トンネル(地下)の道路・線路・河川は描かない
};

/**
 * PLATEAU(国交省の3D都市モデル)の建物。tools/plateau-converter で地域の分を変換して DATA_DIR に置く。
 * 変換したタイルがある所は PLATEAU の形と高さを使い、無い所は OpenStreetMap の建物を使う。
 */
export const PLATEAU = {
  DATA_DIR: 'region-data/plateau',
  MANIFEST: 'manifest.json',
  ZOOM: 14,                  // 変換したタイルのズーム(建物を立体で出すズームと同じ)
  EXTENT: 4096,              // タイル内の座標の細かさ(ベクトルタイルと同じ)
  CATALOG_URL: 'https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets',
  LOD: '1',                  // 箱型の建物(屋根の形は無いが、データが軽い)
  PREFECTURE_CODES: ['11', '13', '14'],   // 範囲にかかる都県(埼玉・東京・神奈川)。地域を変えたら見直す
  CREDIT: '3D都市モデル(Project PLATEAU)(国土交通省)を加工して作成',
};

/** 建物の立体表示 */
export const BUILDINGS = {
  MIN_ZOOM: 14,              // このズームのタイルが表示されているときだけ建物を出す
  MIN_SCREEN_PX: 600,        // 画面上でこの大きさ以上に映るタイルだけ建物を読み込む(データが大きいため)
  DEFAULT_HEIGHT_M: 8,       // 高さの情報が無い建物
  MIN_HEIGHT_M: 3,
  TRUE_HEIGHT: true,         // 建物は「高さの強調」をかけず実際の高さで立てる(地面は強調する)
};

/** タイルメッシュ */
export const MESH = {
  SEGMENTS: 64,              // 1タイルの分割数(データのあるズーム)
  MIN_SEGMENTS: 8,           // データより細かいズームで減らすときの下限
  SKIRT_TILE_RATIO: 0.02,    // LOD の境目の隙間を隠す「スカート」の深さ(タイル幅に対する比)
  SKIRT_RELIEF_RATIO: 0.1,   // 同じく(タイル内の高低差に対する比)
  BBOX_HEIGHT_MARGIN: 1.05,  // 視錐台判定で高さに持たせる余裕
};

/** タイルの読み込みとキャッシュ */
export const LOADER = {
  MAX_IN_FLIGHT: 8,
  OSM_WORKERS: 2,            // OSM の処理を行う Web Worker の数
  WORKER_TILE_CACHE: 24,     // Worker が読み取り済みの OSM タイルを覚えておく数(表面の地図と建物で使い回す)
  // この時間(ミリ秒)以上見ていないタイルは、読み込み待ちから外す。
  // フレーム数で数えると、GPU が無く描画が遅い環境では、なかなか外れない
  STALE_MS: 1500,
  RETRY_MS: 5000,
  CACHE_MAX: 900,
  CACHE_KEEP: 650,
  RELEASE_IDLE_FRAMES: 300,  // これ以上使っていないタイルは、表面の画像と建物を先に捨てて GPU のメモリを空ける
};

/** 詳細度: 画面上のタイルの大きさがこの画素数を超えたら細かいタイルに分ける */
export const LOD = {
  SPLIT_PX: 320,
  // 描くタイルの最も細かいズーム。データ(標高・OSM)はズーム14までなので、それより細かいタイルは
  // 親のデータから作る(表面の地図を細かく描き直し、近くでもぼやけないようにする)
  MAX_ZOOM: 16,
  FOG_CULL_RATIO: 0.2,       // 遠い面のこの割合より遠いタイルは描かない(霧で見えない。FOG.END / VIEW.FAR より大きく)
};

/** カメラ */
export const CAMERA = {
  START_RANGE_KM: 70,        // 最初に見える範囲(地域の中心から)
  START_AZ_DEG: 0,
  START_EL_DEG: 50,
  EL_MIN_DEG: 8,
  EL_MAX_DEG: 89,
  DIST_MIN_M: 300,
  DIST_MAX_M: 150000,        // 地域全体が収まる程度まで引ける
  RANGE_FIT_MARGIN: 1.05,    // 「見える範囲」を画面に収めるときの余裕
  ROTATE_AZ_DEG_PER_PX: 0.15,
  ROTATE_EL_DEG_PER_PX: 0.12,
  ZOOM_PER_WHEEL_DELTA: 0.0012,
  DOUBLE_CLICK_ZOOM: 0.5,    // ダブルクリックで距離をこの倍率にする
  PAN_MIN_SIN_EL: 0.35,      // 低い角度で移動量が大きくなりすぎないための下限
  PAN_MARGIN_KM: 5,          // 地域の範囲の外へ注視点を出せる幅
  GROUND_FOLLOW_PER_S: 4,    // 注視点の高さを地面に合わせる速さ
  GROUND_EPSILON_M: 0.5,
};

/** 霧と空(遠くを空の色に溶かす)。距離は描画座標(注視点まで 1) */
export const FOG = {
  COLOR: [0.86, 0.90, 0.93],
  START_BASE: 1.0,           // 霧が始まる距離 = START_BASE + START_PER_INV_SIN_EL / sin(仰角)
  START_PER_INV_SIN_EL: 0.35,
  END: 6,                    // ここで完全に空の色になる(LOD.FOG_CULL_RATIO × VIEW.FAR より近く)
};

/** 地形の見た目(固定) */
export const LOOK = {
  EXAGGERATION: 1.5,         // 高さの強調
  SHADE: 0.75,               // 陰影の強さ(0〜1)
  LIGHT_AZ_DEG: 315,         // 光の方位(北=0、時計回り。北西から当てるのが地図の慣例)
  LIGHT_EL_DEG: 40,          // 光の高さ
  CONTOURS: false,           // 等高線(Google Earth に近づけるため既定では描かない)
};

/** 地図の色 */
export const STYLE = {
  SKY_TOP: [0.55, 0.72, 0.90],
  SKY_HORIZON: [0.86, 0.90, 0.93],
  WATER: [0.67, 0.81, 0.89],
  BUILDING: [0.93, 0.91, 0.88],      // 壁
  BUILDING_ROOF: [0.86, 0.85, 0.84],  // 屋根
  BUILDING_AMBIENT: 0.72,
  BUILDING_BASE_SHADE: 0.78,          // 建物の根元の暗さ(地面との接地感を出す)
  BUILDING_BASE_SHADE_HEIGHT_M: 12,   // この高さまでで暗さが消える
  CONTOUR_INK: [0.42, 0.30, 0.20],
  CONTOUR_MINOR: { WIDTH_PX: 0.9, ALPHA: 0.28 },
  CONTOUR_MAJOR: { WIDTH_PX: 1.7, ALPHA: 0.55, EVERY: 5 },
  CONTOUR_FADE: { START: 0.25, LENGTH: 0.25 },   // 線が詰まった所を消す(1画素あたりの本数)
  CONTOUR_INTERVALS_M: [10, 20, 50, 100, 200, 500, 1000],
  CONTOUR_AUTO_RATIO: 0.006, // 自動の間隔 = 見ている距離(m) × この値
  HILLSHADE: { GAIN: 0.9, MIN: 0.35, MAX: 1.25 },
  RAMP_TEXELS: 512,
  RAMP_MAX_M: 4000,
  // 段彩: 標高(m)と色。低い土地は淡い色にし、森・公園は表面の地図で緑に塗る
  // (平地がすべて緑だと街まで緑に見えるため。Google Earth の見え方に近づける)
  RAMP: [
    [0, '#dfe4cf'], [100, '#e3e3c8'], [300, '#e6dfbf'], [600, '#e3d3ad'], [1000, '#d9c09a'],
    [1500, '#ccad8a'], [2000, '#bba08a'], [2500, '#b3a59b'], [3000, '#d6d0c8'], [4000, '#f8f6f2'],
  ],
};

/**
 * 動画の書き出し。GPU が無くても滑らかになるよう、画面を撮るのではなく1コマずつ描いて MP4 にする。
 */
export const EXPORT = {
  // H.264 Constrained Baseline・レベル 4.2(1080p 60fps まで)。B フレームを使わないので MP4 の組み立てが単純になる
  CODEC: 'avc1.42e02a',
  // 圧縮の仕組みを選ぶ順。環境ごとの違いで失敗しにくいソフトウェア圧縮を先に試す
  HARDWARE_ACCELERATION_ORDER: ['prefer-software', 'no-preference'],
  BITS_PER_SECOND: 16_000_000,
  KEYFRAME_INTERVAL_SEC: 2,  // 編集ソフトで扱いやすいよう、2秒ごとにキーフレームを入れる
  MAX_ENCODE_QUEUE: 4,       // 圧縮待ちのコマがこれより多ければ描くのを待つ(メモリを抑える)
  POLL_MS: 50,               // 地図の読み込み・圧縮を待つ間隔
  MAX_WAIT_PER_FRAME_MS: 30000,   // 1コマで地図を待つ上限(通信が止まっても書き出しを終えられるように)
  PATH_SMOOTHING_SEC: 0.25,  // 記録した動きをならす幅(前後この秒数の平均)
  ORBIT_SEC: { MIN: 3, MAX: 300, DEFAULT: 20 },
  FILE_BASE_NAME: 'terrain',
  SERVER_API: '/api/video/',    // serve.py の動画の窓口(serve.py の API_PREFIX と同じ)。video/ に少しずつ保存する
  CHECKPOINT_SEC: 10,
  // 先読み: 描いているコマのこの秒数先までのタイルを、描くのと並行して読み込んでおく(待ち時間を減らす)
  LOOKAHEAD_SEC: 3,
  LOOKAHEAD_STEP_SEC: 0.5,   // 先読みするコマの間隔(全部のコマで調べると、そのぶん遅くなるため)           // この秒数分ごとに書き込んで進み具合を記録する(止まっても、ここから再開できる)
  URL_REVOKE_MS: 10000,
};
