# سراب — دليل الرسم والواجهة

## 0. طريقة الاستعمال

1. ولّد صورة واحدة في كل طلب: **STYLE** ثم وصف الصورة ثم **AVOID**.
2. ابدأ بمبروكة. أعد المحاولة حتى يعجبك الأسلوب، ثم أرفق تلك الصورة مع كل طلب بعدها واكتب: `Match the art style of the attached reference exactly.`
3. الـAI يرسم **الرسمة فقط**. الإطار والاسم العربي ورقم الثبات والنص يضيفها الموقع بالكود.
4. المقاس: `2:3` (1024×1536) للأوراق، `1:1` (1024×1024) للرموز، `9:16` للخلفيات.
5. احفظ باسم الملف المذكور بجانب كل وصف.

### STYLE
```
Hand-painted storybook illustration for a mobile card game. A fantasy North African desert salt caravan, long ago, not a real historical place or person. Confident dark-brown ink outlines, flat warm colors with soft gouache texture, one strong light source from the upper left, every figure casts a long expressive shadow. Palette: sand #D9B680, burnt orange #C4602D, deep indigo #1F2A55, bone white #F1E8D6, dark brown #2B1B12, turquoise accent #2F8F8B. Centered composition, subject inside the middle 80%, simple uncluttered background.
```

### AVOID
```
No text, no letters, no numbers, no watermark, no signature, no card frame or border, no photorealism, no 3D render, no anime style, no gore, no religious symbols, no extra fingers, no cropped head.
```

## 1. الهوية البصرية

| العنصر | القيمة |
| --- | --- |
| خلفية داكنة | `#141A33` |
| خلفية فاتحة | `#F1E8D6` |
| ورقة حمراء (أثر) | `#B23A2E` |
| خضراء (مرة واحدة) | `#4C7A4A` |
| زرقاء (دائمة) | `#2F6690` |
| صفراء (لحظية) | `#E0A526` |
| سوداء (حدث) | `#14110F` |
| السراب | `#6E4A9E` |

- الخطوط (Google Fonts المجانية): `Reem Kufi` للعناوين، و`Cairo` للنص.
- التوقيع البصري: **الظل**. كل شخصية وكل ورقة فيها ظل طويل.
- لا تعتمد على اللون وحده: لكل نوع رمز أيضاً (قدم = أثر، ريح = خضراء، حبل = زرقاء، برق = صفراء، قمر = سوداء).

## 2. قالب الورقة (يُبنى بالكود)

- **الوجه:** شريط علوي (رمز النوع والقيمة)، ثم الرسمة (60%)، ثم الاسم، ثم التأثير في سطرين.
- **الشخصية:** رقم الثبات في دائرة أعلى اليمين، ونجوم المستوى أعلى اليسار، ثم الميزة (أخضر) والعيب (أحمر).
- **حركة الكشف:** الورقة تنقلب 3D، وظل السراب يتلوّى بعد الانقلاب.

## 3. ظهر الأوراق

- `back-shadow.png`
```
Symmetrical card back: a single long human shadow stretching across rippled sand dunes, seen from above, deep indigo and sand, ornamental desert geometric pattern around the edges.
```
- `back-deck.png`
```
Symmetrical card back: a circular trail of camel and human footprints around an eight-pointed star made of salt crystals, burnt orange and dark brown.
```
- `back-character.png`
```
Symmetrical card back: silhouette of a caravan of camels and travelers against a huge low sun, turquoise and indigo.
```

## 4. أوراق الظل (الهوية)

- `shadow-human.png`
```
A traveler standing at sunrise, seen from behind, the shadow on the sand matches the body perfectly, warm calm light.
```
- `shadow-mirage.png`
```
A traveler standing in heat haze, the face looks ordinary but the shadow on the sand is a tall twisted non-human shape with horns of smoke and two pale violet eyes, eerie purple tint.
```
- `shadow-guide.png`
```
A protective shadow holding a brass lantern and a round shield over a sleeping traveler under the stars.
```
- `shadow-tracker.png`
```
A crouching tracker's hand tracing footprints in moonlit sand, one sharp watchful eye reflected in a small mirror.
```

### أختام القصاص (1:1، توضع فوق ظل بشري)

- `seal-ash.png` — `round wax seal emblem showing a half-burnt card and embers`
- `seal-mask.png` — `round wax seal emblem showing two swapped masks`
- `seal-eye.png` — `round wax seal emblem showing an open eye`
- `seal-hand.png` — `round wax seal emblem showing an open hand taking a card`

## 5. أوراق السحب

### حمراء
لوّن الخلفية بدرجات `#B23A2E`.

| الملف | الورقة | الوصف (ينسخ كما هو) |
| --- | --- | --- |
| `trace-1.png` | أثر | `a single bare footprint pressed deep in red sand` |
| `trace-3.png` | أثر ثقيل | `a trail of three deep footprints crossing a red dune` |
| `trace-7.png` | البصمة | `a giant glowing handprint on a cracked red rock` |
| `bale-10.png` | بالة | `one huge heavy bale of salt wrapped in rough rope, crushing the red sand beneath it` |
| `bale-15.png` | بالتان | `two huge salt bales stacked, about to topple, long menacing shadow, red sky` |

### خضراء

| الملف | الورقة | الوصف |
| --- | --- | --- |
| `wind.png` | ريح تمحو | `a gentle wind sweeping footprints away from the sand, green-tinted sky` |
| `nap.png` | قيلولة | `a traveler dozing under a palm with a cloth over the face` |
| `fire.png` | حريق الخيمة | `a small tent on fire with playing cards turning to ash` |
| `swap.png` | تبديل الأحمال | `two camels exchanging their loads, curved motion arrows of dust` |
| `saddlebag.png` | الخُرج | `an open woven saddlebag showing three things: a mask, a coin and a bundle of cards` |
| `untie.png` | فك العقدة | `two hands untying a complicated knot, green light` |
| `checkmate.png` | كش ملك | `a fallen traveler's shadow rising back to its feet, golden crown of light above, rare legendary feeling` |

### زرقاء

| الملف | الورقة | الوصف |
| --- | --- | --- |
| `rope.png` | الحبل | `two wrists of different people tied by one twisted rope, blue night tones` |
| `tongue.png` | عقدة اللسان | `a traveler with a knotted blue scarf tied over the mouth, wide eyes` |
| `shackle.png` | القيد | `an old iron shackle half buried in blue moonlit sand` |

### صفراء

| الملف | الورقة | الوصف |
| --- | --- | --- |
| `last-moment.png` | آخر لحظة | `a bronze hourglass with the last grain falling, footprints flying backwards in a golden burst` |
| `guard-hand.png` | يد الحارس | `a strong open hand stopping a flying card in mid-air, golden flash` |
| `mirror.png` | مرآة | `an ornate hand mirror reflecting a hidden shadow, golden glow` |

### سوداء

| الملف | الورقة | الوصف |
| --- | --- | --- |
| `night.png` | ليلة السراب | `a huge pale moon over sleeping tents, violet eyes glowing in the darkness, black and indigo` |
| `qibli.png` | هبّة القبلي | `a towering sandstorm face swallowing the camp, shadows being pulled sideways to the left` |

## 6. الشخصيات

ابدأ كل وصف بـ `Character portrait, chest-up, facing slightly left.` وأضف حسب المستوى:

- قوية ★★★: `low heroic angle, golden rim light, rich ornaments`
- متوسطة ★★: `eye level, warm light`
- ضعيفة ★: `slightly high angle, soft pale light, humble worn clothes`

| الملف | الشخصية | المستوى | الوصف |
| --- | --- | --- | --- |
| `mabrouka.png` | مبروكة العطّارة | ★★★ | `elderly herbalist woman about 70, silver braids, indigo headscarf, bundles of dried herbs, necklace of amber, kind but piercing eyes` |
| `salem.png` | سالم الحدّاد | ★★★ | `huge broad blacksmith about 45, short black beard, scarred forearms, leather apron, heavy hammer on one shoulder, sparks` |
| `darwish.png` | الدرويش | ★★★ | `mysterious tall dervish of unknown age, patched multicolor cloak, wooden prayerless staff, face half hidden by hood, shadow shaped differently from the body but friendly` |
| `aisha.png` | عيشة المنجّمة | ★★ | `young woman stargazer about 25, night-blue shawl with tiny stars, brass astrolabe held up` |
| `masouda.png` | مسعودة الراوية | ★★ | `lively old storyteller woman, striped red and ochre wrap, hands mid-gesture, mischievous grin` |
| `khalifa.png` | خليفة الصيّاد | ★★ | `lean hunter about 35, sand-colored head wrap, falcon on his arm, narrowed eyes` |
| `fatima.png` | فطيمة الخيّاطة | ★★ | `focused seamstress about 30, green dress, red thread wound around fingers, large bone needle` |
| `omran.png` | عمران السقّا | ★★ | `cheerful water carrier about 40, bulging goatskin bag, copper cup, sweating` |
| `zainab.png` | زينب القابلة | ★★ | `calm midwife about 50, white head cover, small oil lamp cupped in both hands` |
| `bashir.png` | بشير الضرير | ★★ | `blind old former caravan guide, cloth band over eyes, long carved staff, head tilted as if listening` |
| `mansour.png` | منصور الجمّال | ★★ | `sturdy camel driver about 38, braided rope over shoulder, a camel head leaning beside him` |
| `wanis.png` | ونيس الحارس | ★★ | `young night guard about 22, spear and lantern, alert posture` |
| `taher.png` | الطاهر التاجر | ★ | `plump merchant about 55, too many coin pouches, nervous sly smile` |
| `nawara.png` | نوّارة بنت الواحة | ★ | `brave oasis girl about 16, palm blossom behind ear, oversized traveling cloak, defiant look, fully modest clothing` |
| `saliha.png` | صالحة المغنّية | ★ | `gentle singer about 28, frame drum, eyes closed, musical ribbons of sand around her` |

## 7. الرموز (1:1، خلفية بيضاء لتُزال)

- `dinar.png` — `a single thick gold coin with an embossed salt crystal, front view, plain white background`
- `bone.png` — `a small ancient animal bone amulet with red thread, plain white background`
- `shield.png` — `a round leather and brass desert shield, plain white background`
- `lantern.png` — `a small brass lantern glowing warm, plain white background`

## 8. الخلفيات (9:16)

- `bg-camp-day.png` — `top-down view of a caravan campfire circle, empty center space, warm day, low detail`
- `bg-camp-night.png` — `same camp at night under a large moon, deep indigo, low detail, dark enough for white text on top`
- `bg-oasis.png` — `a green oasis seen at dawn after a long journey, hopeful light`

## 9. واجهة الموقع (برومت لأداة تصميم أو للمبرمج)

```
Design a mobile-first Arabic (RTL) web game UI called Sarab, 390px wide, also usable on desktop. Social deduction card game for 4-12 friends, each on their own phone. Colors: dark background #141A33, parchment #F1E8D6, sand #D9B680, orange #C4602D. Fonts: Reem Kufi headings, Cairo body. Touch targets at least 48px.
Screens:
1. Home: create room, join by 5-letter code, nickname only.
2. Lobby: players in a circle, share link button, voice mode toggle (remote / same room), start button for host.
3. Table: other players around the top as avatars showing character, resilience counter (e.g. 4/7), 6 shadow cards, attached blue cards, coins, mic state. Center: draw pile and discard. Bottom: my hand as a fan, my shadows (tap and hold to peek), two main buttons: draw 2 / play.
4. Target picker: tap a card, then tap a player; confirm.
5. Interrupt banner: 5-second countdown ring when a yellow card can be played.
6. Night: identical dark screen for everyone, 15-second ring, grid of player names; secret team sees teammates' marks.
7. Confession: reveal a shadow or risk it.
8. Reveal animation: card flips, mirage shadow twists.
9. End: winners, all roles revealed, event log, play again.
Never show another player's hidden cards. Use icons plus color for card types.
```

## 10. ترتيب التوليد (53 صورة)

1. مبروكة (مرجع الأسلوب)، ثم باقي الشخصيات.
2. ظهر الأوراق وأوراق الظل.
3. الأوراق الحمراء ثم البقية.
4. الرموز والخلفيات.

قبل اعتماد كل صورة: هل الأسلوب مطابق للمرجع؟ هل لا توجد حروف؟ هل الأيدي سليمة؟ هل الرسمة مفهومة وهي صغيرة على الهاتف؟
