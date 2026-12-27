# Starlight · A first desktop mod / 桌面星光

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="../assets/home/starlight-still.webp">
  <img src="../assets/home/starlight.webp" width="100%" alt="A TypeScript edit changes the color of the stars when the character is pressed.">
</picture>

Press the left mouse button on AILIS to scatter stars. This optional example uses only the pet window. It needs no new packages or model calls.

1. From the tray, open the [editable application folder](../../outer/application/README.md). Back up `main.ts` **outside** that folder.
2. Review the code below. On a fresh install, replace the empty `main.ts` with it, leaving `context.ts` in place. Save, then press on AILIS. If you already have customizations, do not overwrite them.
3. Change `color` to `'#ff99ce'`, save and press again. Restore the backup to remove the effect. With reduced motion enabled the stars stay still and disappear.

按下鼠标左键，AILIS 身边会冒出一圈星星。这是可选的桌宠示例，不需要安装依赖或调用模型。

1. 从系统托盘打开[可编辑外围目录](../../outer/application/README.md)，先把 `main.ts` 备份到目录**外**。
2. 读完下方代码后，用它替换新安装时的空入口 `main.ts`，保留同目录的 `context.ts`。保存后点一下桌宠。已有自定义代码时不要直接覆盖。
3. 把 `color` 改成 `'#ff99ce'`，保存后再点一次。恢复备份即可移除效果。开启“减少动态效果”时，星星会静止显示片刻后消失。

```ts
import type { Context } from './context';

export function mount(ctx: Context) {
    if (ctx.role !== 'pet') return;

    const color = '#ffda81';
    const count = 12;
    const layer = document.createElement('div');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:1000';

    ctx.onActivate(() => {
        document.body.append(layer);
        document.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.button !== 0) return;
            const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
            for (let i = 0; i < count; i++) {
                const star = document.createElement('span');
                star.textContent = '\u2726';
                star.style.cssText = `position:absolute;left:${event.clientX}px;top:${event.clientY}px;
                    color:${color};font:${i % 2 ? 18 : 28}px/1 sans-serif;text-shadow:0 0 8px currentColor`;
                layer.append(star);
                const angle = i * 2 * Math.PI / count;
                const at = (r: number) =>
                    `translate(-50%, -50%) translate(${r * Math.cos(angle)}px, ${r * Math.sin(angle)}px)`;
                const radius = i % 2 ? 59 : 88;
                const frames = reduce ? [{ transform: at(radius) }, { transform: at(radius) }] : [
                    { transform: at(8) + ' scale(0)', opacity: 0 },
                    { transform: at(radius) + ' scale(1)', opacity: 1, offset: 0.32 },
                    { transform: at(radius * 1.35) + ' scale(0)', opacity: 0 }
                ];
                const animation = star.animate(frames, { duration: 1250, easing: 'ease-out' });
                animation.onfinish = () => star.remove();
            }
        }, { signal: ctx.signal });
        return () => layer.remove();
    });
}
```

[How updates work / 热更新原理](../engineering/editable-periphery.md) · [Report a problem / 反馈问题](https://github.com/haowenGuo/AILIS/issues/new?template=beta_feedback.yml)
