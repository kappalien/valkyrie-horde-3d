# Valkyrie Horde 3D

使用 **Three.js + TypeScript + Vite + @pixiv/three-vrm + WebSocket** 打造的 3D 開放式多人割草動作遊戲（3D Hack-and-Slash / Horde Action）。

## 遊戲畫面預覽

| 開局 3D 選角、難度選擇與 Top 20 排行榜 | 女性法師：星隕天降與旋轉六芒星法陣 |
| :---: | :---: |
| ![開局選角畫面](docs/screenshots/01-character-select.png) | ![法師星隕天降](docs/screenshots/02-mage-vfx-combat.png) |

| 女性暴力雙刀刺客：裂空十字斬與紅蓮刀氣 | 女性精靈弓箭手：霜風晶刺破土狙擊 |
| :---: | :---: |
| ![雙刀刺客十字斬](docs/screenshots/03-assassin-pyre-combat.png) | ![精靈弓箭手霜風晶刺](docs/screenshots/04-archer-frost-combat.png) |

---

## 核心特色

- **三大女性職業（預留註冊表無限擴充）**：
  - **女性法師（星輝魔導師）**：秘法星彈、Nova Beam 體積螺旋雷射、Cinder Fall 熔岩龜裂星隕、Electrical Sphere 電離黑球＋3D 分岔天雷。
  - **女性精靈弓箭手（月影精靈）**：自動追蹤穿透魔矢、Frost Lance 破土霜晶狙擊、三層聚風九重箭、萬箭齊發＋GPU 翡翠風靈藤蔓。
  - **女性暴力雙刀刺客（猩紅雙刃）**：FBM 電漿連斬、影刃瞬殺四重刀籠、Pyre Crown 烈焰刀環旋風斬、三道裂空紅蓮十字斬。
- **支援 `.VRM` / `.GLB` 一鍵換裝**：直接於選角畫面匯入本機模型（永久存入瀏覽器 `IndexedDB`），支援 VRM 標準人形骨架動作、表情聯動、SpringBone 頭髮裙擺物理與手部發光武器掛載。
- **無限自動生成關卡＋可破壞立體城區**：每關隨機生成 40 棟風格化多層建築（五大生態地貌輪換），所有招式與 Boss 震地皆可拆樓，倒塌壓殺周圍敵潮並爆出強化寶藏。
- **每波領域 Boss ＋ 4 檔難度 ＋ 7 段 20,000 連擊**：支援普通／困難／夢魘／地獄難度，每關必有無限成長的專屬 Boss；附彈跳傷害數字與最高 20,000 HITS 狂暴連擊系統。
- **多人即時組隊 ＋ Top 20 排行榜 ＋ 自動存檔**：支援開房多人同屏割草、全服與本地雙向同步 Top 20 排行榜、單人中途自動存檔與首頁「繼續上次戰役」。

---

## 快速啟動

```bash
npm install

# 開發模式（同時啟動前端 5173 與多人／排行榜伺服器 3001）
npm run dev:all

# 或建置正式版並單埠啟動（http://localhost:3001）
npm run build
npm run start
```

---

## 操作方式

| 操作 | 功能 |
| :--- | :--- |
| `W / A / S / D` 或方向鍵 | 移動（自動對齊當前視角方向） |
| 滑鼠左鍵（可按住） / 右鍵 | 連發／施放選中技能 |
| `1~4` / `Q E R F` / 滑鼠滾輪 | 快速切換並施放技能 |
| `Space` | 瞬步閃避（附無敵幀與殘影） |
| 中鍵拖曳 / `Alt + 左鍵` / `Z·X` | 360° 自由旋轉視角與俯仰角 |
| `Ctrl + 滾輪` / `+` `-` / `V` | 縮放視角遠近 / 切換三種預設視角 |

---

## 技術致謝與開源參考

本專案特效與架構參考了以下優秀的 Three.js 開源項目：
- [achrefelouafi/LinearAbiltyCastingThreeJS](https://github.com/achrefelouafi/LinearAbiltyCastingThreeJS) / [LinearAbilityExtThreeJS](https://github.com/achrefelouafi/LinearAbilityExtThreeJS) / [ProceduralBuildingsThreeJS](https://github.com/achrefelouafi/ProceduralBuildingsThreeJS)
- [pixiv/three-vrm](https://github.com/pixiv/three-vrm)
- [Alchemist0823/three.quarks](https://github.com/Alchemist0823/three.quarks) / [wass08/wawa-vfx](https://github.com/wass08/wawa-vfx)
