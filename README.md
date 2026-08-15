# ELEMENTAL SANDBOX

给 Hao 的单机网页法术沙盒。暗夜平原、第三人称施法者、五种带粒子/光效的法术。无需构建、无需 npm。

线上：<https://mostdesign01-sudo.github.io/elemental-sandbox/>

电脑和手机都能玩。GitHub Pages 提供的是 **模块版**（`index.html` + `main.js`，Three r160 + UnrealBloom）。

## 怎么打开（电脑）

推荐用本地静态服务器（ES Module + import map 在 `file://` 下部分浏览器会拦）：

```bash
cd elemental-sandbox
python3 -m http.server 8080
```

然后浏览器打开：<http://localhost:8080/>

首次需要能访问 CDN（jsDelivr 上的 Three.js r160.1、Mixamo Samba Dancing.fbx、Google Fonts）。

## 手机怎么玩

打开同一 Pages 地址即可。左摇杆移动、右滑视角、点按或 CAST 施法、JUMP 跳跃、底栏选法术、VFX 打开特效面板。

单文件 `elemental-sandbox-mobile.html` 仍可用于 `file://`（无真 Bloom）。完整画面请用模块版 / Pages。

## 电脑操作

| 按键 | 作用 |
| --- | --- |
| 点击画面 | 进入沙盒并锁定鼠标 |
| **W A S D** | 相对镜头移动 |
| 鼠标移动 | 第三人称绕角色转向 |
| **空格** | 跳跃 |
| **1–5** | 选择法术 |
| **鼠标左键** / **F** / **E** | 朝准星落点施法 |

## 法术

1. **Fire Strike** — 火球 + 缎带拖尾 + 爆炸与焦痕
2. **Ice Shard** — 冰晶弹 + 霜爆与碎冰
3. **Meteor Strike** — 天降陨石、地面熔坑、镜头震动
4. **Radiant Vision** — 神光环 + 光柱脉冲
5. **Pillar of Light** — 垂直圣光柱 + 地面符印

角色优先加载 Three 示例的 Mixamo Samba Dancing.fbx（保留原贴图与人脸）。加载失败时使用明显的程序人形。右侧 **VFX Editor** 可调 Bloom / 雾 / 曝光 / 尘埃 / God Rays 以及各法术颜色与强度。

## 文件

- `index.html` — 页面、HUD、VFX Editor、触控层、CDN import map
- `main.js` — 场景、GLTF 角色、粒子、法术、镜头、触控
- `elemental-sandbox-mobile.html` — 单文件手机备用（UMD）
- `README.md` — 本说明

技术：Vanilla JS + Three.js r160.1。EffectComposer + UnrealBloomPass + ACES + vignette。无构建步骤。
