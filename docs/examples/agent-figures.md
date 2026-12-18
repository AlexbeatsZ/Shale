改变力常数，观察势能的变化。弹簧的弹性势能是 $U(x)=kx^2/2$。固定伸长量时，劲度系数 $k$ 加倍，储存的能量也加倍。

~~~mermaid
flowchart LR
 A["增大劲度系数 $k$"] --> B[同一位移需要更大的力] --> C[储能增加]
~~~

在弹性限度内，力与伸长量成正比。下图阴影的面积就是缓慢拉伸时外力做的功。

~~~svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 155" fill="currentColor" font-size="14" data-shale-diagram="true">
  <path d="M70 125H458M70 125V13" stroke="currentColor" fill="none"/>
  <path d="M70 125L370 25V125Z" fill="#17a995" fill-opacity=".19"/>
  <path d="M70 125L370 25" stroke="#17a995" stroke-width="3"/>
  <path d="M70 25H370V125" stroke="currentColor" opacity=".6" fill="none" stroke-dasharray="4 4"/>
  <text x="7" y="18">$F$ (N)</text><text x="386" y="30">$F=kx$</text>
  <text x="232" y="102">$U=\frac{1}{2}kx^2$</text><text x="425" y="145">$x$ (m)</text>
  <text x="62" y="143">0</text>
</svg>
~~~

拖动滑杆，比较同一位移处的势能。虚线始终是 $k=2$ N/m 的参考曲线，圆点标出 $x=1$ m 处的势能。

~~~html
<style>
body { margin: 0; color: inherit }
figure { margin: 0 auto; max-width: 640px; padding: 12px 16px }
svg { display: block; width: 100%; fill: currentColor }
label { display: flex; gap: 12px; align-items: center }
input { flex: 1; min-width: 64px; accent-color: #0c9485 }
output { min-width: 54px; font-variant-numeric: tabular-nums }
</style>
<figure>
<svg viewBox="0 0 500 210">
  <path d="M38 182H470M254 182V17" stroke="currentColor" opacity=".65"/>
  <path d="M54 22H454M54 102H454" stroke="currentColor" opacity=".15"/>
  <g text-anchor="middle">
    <text x="54" y="202">−1</text><text x="254" y="202">0</text><text x="454" y="202">1</text>
  </g>
  <text x="20" y="26">2.5</text><text x="20" y="106">1.25</text>
  <text x="265" y="18">$U$ (J)</text><text x="462" y="173">$x$ (m)</text>
  <path d="M54 118Q254 246 454 118" fill="none" stroke="currentColor" stroke-dasharray="5 5" stroke-width="2" opacity=".5"/>
  <path id="curve" stroke="#0c9485" stroke-width="3" fill="none"/>
  <circle id="point" cx="454" r="5" fill="#0c9485"/>
  <text id="energy" x="440" text-anchor="end"></text>
</svg>
<label>$k$ <input type="range" min="1" max="5" step="1" value="2"><output></output></label>
</figure>
<script>
const slider = document.querySelector('input');
function draw() {
  const k = Number(slider.value);
  const u = k / 2;
  const y = 182 - 64 * u;
  document.querySelector('output').value = k + ' N/m';
  document.querySelector('#curve').setAttribute('d', 'M54 ' + y + ' Q254 ' + (364 - y) + ' 454 ' + y);
  document.querySelector('#point').setAttribute('cy', y);
  const label = document.querySelector('#energy');
  label.setAttribute('y', y - 5);
  label.textContent = u.toFixed(1) + ' J';
}
slider.addEventListener('input', draw);
draw();
</script>
~~~
