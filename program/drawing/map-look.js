// 1フレーム分の見た目の設定を、固定の設定(LOOK)と今の見ている距離から作る。
import { LOOK, STYLE } from '../settings.js';

/** 等高線の間隔(m)。見ている距離に合わせて決める。描かないときは 0 */
function contourInterval(viewMeters) {
  if (!LOOK.CONTOURS) return 0;
  return STYLE.CONTOUR_INTERVALS_M.find((s) => s >= viewMeters * STYLE.CONTOUR_AUTO_RATIO) ?? 0;
}

/** @param viewMeters カメラから注視点までの距離(m) */
export function mapLook(viewMeters) {
  return {
    exag: LOOK.EXAGGERATION,
    shade: LOOK.SHADE,
    lightAz: LOOK.LIGHT_AZ_DEG,
    lightEl: LOOK.LIGHT_EL_DEG,
    contourInterval: contourInterval(viewMeters),
    surface: true,
    buildings: true,
  };
}
