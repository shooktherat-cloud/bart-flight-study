/*
 * RTPS（民航飞行员冒险倾向性人格量表，汪磊、线媛媛、高杉，2024）
 * “（驾驶）感觉寻求”因子项目（原量表第8–14题，共7题）。
 *
 * 来源：中国健康心理学杂志, 2024, 32(8): 1232–1239，表1。
 * 题项编号 originalNumber 沿用原量表编号；本实验只呈现与该因子对应的7个项目。
 * 计分：Likert 5点，1 = 非常不符合，5 = 非常符合；得分越高表示驾驶感觉寻求越强。
 * 原文未报告该因子含反向计分题；正式使用前请按正式量表及授权要求核对。
 */
window.RTPS_ITEMS = [
  { id: 'rpts08', originalNumber: 8, text: '我开车时常常觉得自己像一个赛车手。', dimension: 'drivingSensationSeeking', reverse: false },
  { id: 'rpts09', originalNumber: 9, text: '我想驾驶时速超过300公里的汽车。', dimension: 'drivingSensationSeeking', reverse: false },
  { id: 'rpts10', originalNumber: 10, text: '我喜欢在有很多急转弯的路上开车。', dimension: 'drivingSensationSeeking', reverse: false },
  { id: 'rpts11', originalNumber: 11, text: '如果我能在陡峭的山路上快速驾驶汽车，我会非常享受这样的体验。', dimension: 'drivingSensationSeeking', reverse: false },
  { id: 'rpts12', originalNumber: 12, text: '我追求在道路上驾驶汽车带来的刺激感。', dimension: 'drivingSensationSeeking', reverse: false },
  { id: 'rpts13', originalNumber: 13, text: '我追求狂野驾驶（汽车）的感觉。', dimension: 'drivingSensationSeeking', reverse: false },
  { id: 'rpts14', originalNumber: 14, text: '我喜欢低空驾驶航空器飞行的感觉。', dimension: 'drivingSensationSeeking', reverse: false }
];
