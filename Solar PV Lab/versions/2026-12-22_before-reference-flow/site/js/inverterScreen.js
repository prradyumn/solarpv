// The inverter's LCD (generic string inverter, no brand): status, AC power, today's energy, string currents S1 / S2, fault code.
// Drawn on a 512 x 288 canvas used as the texture of bos.inverter.display AND copied into the S5 card.
import { t } from './audio.js';

export function drawScreen(cv, o) {
  const x = cv.getContext('2d'), W = cv.width, H = cv.height;
  const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0d2a33'); bg.addColorStop(1, '#081c22');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const on = o && o.status === 'ok', night = !o || o.status === 'night';
  const fg = '#d9f6ff', dim = '#7fb3c2', good = '#5ef59a', warn = '#ffcf4d';
  x.textBaseline = 'alphabetic';
  const F = (w, s) => `${w} ${s}px Poppins, GU, 'Noto Sans Devanagari', sans-serif`;
  // top bar: status + code
  x.fillStyle = 'rgba(255,255,255,.06)'; x.fillRect(0, 0, W, 54);
  x.fillStyle = on ? good : night ? dim : warn; x.beginPath(); x.arc(28, 27, 9, 0, 7); x.fill();
  x.font = F(600, 24); x.fillStyle = fg; x.textAlign = 'left';
  x.fillText(t('s5_invStatus') + ': ' + (on ? t('s5_invRunning') : night ? 'Standby' : String(o.status).replace('_', ' ')), 48, 35);
  x.font = F(500, 19); x.textAlign = 'right'; x.fillStyle = o && o.code ? warn : dim;
  x.fillText(o && o.code ? 'Code ' + o.code : t('s5_invNoCode'), W - 16, 35);
  // big AC power
  x.textAlign = 'left'; x.fillStyle = dim; x.font = F(500, 20); x.fillText(t('s5_invAc'), 20, 92);
  x.fillStyle = fg; x.font = F(700, 64); const pw = o ? Math.round(o.pAC) : 0; x.fillText(pw.toLocaleString('en-IN'), 20, 156);
  const w1 = x.measureText(pw.toLocaleString('en-IN')).width; x.font = F(600, 28); x.fillStyle = dim; x.fillText('W', 28 + w1, 156);
  // today
  x.textAlign = 'right'; x.fillStyle = dim; x.font = F(500, 20); x.fillText(t('s5_invToday'), W - 20, 92);
  x.fillStyle = fg; x.font = F(700, 44); x.fillText((o ? o.todayKWh : 0).toFixed(1), W - 74, 150); x.font = F(600, 22); x.fillStyle = dim; x.fillText('kWh', W - 20, 150);
  // strings
  x.fillStyle = 'rgba(255,255,255,.07)'; x.fillRect(12, 184, W - 24, 92);
  const col = (lab, a, v, cx) => {
    x.textAlign = 'left'; x.fillStyle = dim; x.font = F(500, 19); x.fillText(lab, cx, 214);
    x.fillStyle = a < .1 && on ? warn : fg; x.font = F(700, 36); x.fillText(a.toFixed(1) + ' A', cx, 258);
    x.fillStyle = dim; x.font = F(500, 17); x.fillText(Math.round(v) + ' V', cx + 140, 258);
  };
  col(t('s5_invS1'), o ? o.iS1 : 0, o ? o.vOp : 0, 26); col(t('s5_invS2'), o ? o.iS2 : 0, o ? o.vOp : 0, W / 2 + 10);
  x.strokeStyle = 'rgba(255,255,255,.12)'; x.beginPath(); x.moveTo(W / 2, 194); x.lineTo(W / 2, 266); x.stroke();
}
