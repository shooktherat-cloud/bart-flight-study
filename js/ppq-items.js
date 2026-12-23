/*
 * 积极心理资本问卷（Positive Psycap Questionnaire, PPQ）
 * ------------------------------------------------------------------
 * 来源：张阔, 张赛, 董颖红. 积极心理资本：测量及其与心理健康的关系.
 *       心理与行为研究, 2010, 8(1), 58–64.
 *
 * 26 个题目，7 点计分：
 *   1 = 完全不符合，2 = 不符合，3 = 有点不符合，4 = 说不清，
 *   5 = 有点符合，6 = 比较符合，7 = 完全符合。
 *
 * 四个维度（按题目顺序）：
 *   自我效能：1、3、5、7、9、11、13
 *   韧性：    2、4、6、8、10、12、14
 *   希望：    15、17、19、21、23、25
 *   乐观：    16、18、20、22、24、26
 *
 * 反向计分：8、10、12、14、25。
 *
 * 注意：量表题目版权归原作者/出版方所有，研究使用前请核对所依据的版本，
 *       并按学校要求规范引用；如导师提供了纸质/授权版本，请以该版本为准。
 */
window.PPQ_ITEMS = [
  { id: 'ppq01', text: '很多人欣赏我的才干。', dimension: 'selfEfficacy', reverse: false },
  { id: 'ppq02', text: '我不爱生气。', dimension: 'resilience', reverse: false },
  { id: 'ppq03', text: '我的见解和能力超过一般人。', dimension: 'selfEfficacy', reverse: false },
  { id: 'ppq04', text: '遇到挫折时，我能很快地恢复过来。', dimension: 'resilience', reverse: false },
  { id: 'ppq05', text: '我对自己的能力很有信心。', dimension: 'selfEfficacy', reverse: false },
  { id: 'ppq06', text: '生活中的不愉快，我很少在意。', dimension: 'resilience', reverse: false },
  { id: 'ppq07', text: '我总是能出色地完成任务。', dimension: 'selfEfficacy', reverse: false },
  { id: 'ppq08', text: '糟糕的经历会让我郁闷很久。', dimension: 'resilience', reverse: true },
  { id: 'ppq09', text: '面对困难时，我会很冷静地寻求解决的方法。', dimension: 'selfEfficacy', reverse: false },
  { id: 'ppq10', text: '我觉得自己活得很累。', dimension: 'resilience', reverse: true },
  { id: 'ppq11', text: '我乐于承担困难和有挑战性的工作。', dimension: 'selfEfficacy', reverse: false },
  { id: 'ppq12', text: '不顺心的时候，我容易垂头丧气。', dimension: 'resilience', reverse: true },
  { id: 'ppq13', text: '身处逆境时，我会积极尝试不同的策略。', dimension: 'selfEfficacy', reverse: false },
  { id: 'ppq14', text: '压力大的时候，我会吃不好、睡不香。', dimension: 'resilience', reverse: true },

  { id: 'ppq15', text: '我积极地学习和工作，以实现自己的理想。', dimension: 'hope', reverse: false },
  { id: 'ppq16', text: '情况不确定时，我总是预期会有很好的结果。', dimension: 'optimism', reverse: false },
  { id: 'ppq17', text: '我正在为实现自己的目标而努力。', dimension: 'hope', reverse: false },
  { id: 'ppq18', text: '我总是看到事物好的一面。', dimension: 'optimism', reverse: false },
  { id: 'ppq19', text: '我充满信心地追求自己的目标。', dimension: 'hope', reverse: false },
  { id: 'ppq20', text: '我觉得社会上好人还是占绝大多数。', dimension: 'optimism', reverse: false },
  { id: 'ppq21', text: '对自己的学习和生活，我有一定的规划。', dimension: 'hope', reverse: false },
  { id: 'ppq22', text: '大多数的时候，我都是意气风发的。', dimension: 'optimism', reverse: false },
  { id: 'ppq23', text: '我很清楚自己想要什么样的生活。', dimension: 'hope', reverse: false },
  { id: 'ppq24', text: '我觉得生活是美好的。', dimension: 'optimism', reverse: false },
  { id: 'ppq25', text: '我也不知道自己的生活目标是什么。', dimension: 'hope', reverse: true },
  { id: 'ppq26', text: '我觉得前途充满希望。', dimension: 'optimism', reverse: false }
];

window.PPQ_DIMENSIONS = {
  selfEfficacy: '自我效能',
  resilience: '韧性',
  hope: '希望',
  optimism: '乐观'
};
