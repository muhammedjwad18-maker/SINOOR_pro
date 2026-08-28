// نرخی خاڵ و پاداشتی مامناوەند بەپێی ئاستی توندی (بە دینار)
// ئەم بڕانە لای سێرڤەرەوە دیاریدەکرێن، هەرگیز لە کلایەنتەوە وەرمەگیرن،
// بۆ ئەوەی بەکارهێنەرێک نەتوانێت خۆی پاداشتی خۆی دیاری بکات.

const SEVERITY = {
  critical: { points: 10, minReward: 500000, maxReward: 1500000 },
  high: { points: 6, minReward: 200000, maxReward: 500000 },
  medium: { points: 3, minReward: 75000, maxReward: 200000 },
  low: { points: 1, minReward: 25000, maxReward: 75000 },
  info: { points: 0, minReward: 0, maxReward: 0 },
};

const VALID_SEVERITIES = Object.keys(SEVERITY);
const VALID_STATUSES = ["submitted", "triaging", "accepted", "resolved", "rejected"];

function isValidSeverity(s) {
  return VALID_SEVERITIES.includes(s);
}

function isValidStatus(s) {
  return VALID_STATUSES.includes(s);
}

module.exports = { SEVERITY, VALID_SEVERITIES, VALID_STATUSES, isValidSeverity, isValidStatus };
