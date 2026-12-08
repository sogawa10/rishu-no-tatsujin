import { getCourseContent } from './courseData.js'

// 不足単位数の計算に用いる修得状況（落単は数えない）
const COUNTED_STATUSES = ['修得', '履修中']

// getCourseContent に渡す，科目コードとクラスの組
function toCourseKey(record) {
  return { 科目コード: record.科目コード, クラス: record.クラス ?? null }
}

// 科目が区分の match をすべて満たすか（match がない最上位区分は，すべての科目が属する）
function matchesCategory(course, match) {
  return Object.entries(match ?? {}).every(([key, value]) => course[key] === value)
}

// 時間割のうち，開講期間（データベースにない科目は学期）が term の科目の単位の合計
function sumTermCredits(database, records, manualCourses, term) {
  let total = 0
  for (const record of records) {
    const content = getCourseContent(database, toCourseKey(record))
    if (content && content.開講期間 === term) total += content.単位
  }
  for (const course of manualCourses) {
    if (course.学期 === term) total += course.単位
  }
  return total
}

// 区分ごとに修得単位数と不足単位数を求める（5章の手順）．
// courses には，上位区分の match をすべて満たす科目だけが入っている．
// parentNames は上位区分の区分名の一覧（最上位区分の合計は含めない）で，最上位区分では null．
// 戻り値の rows は，この区分とその下位区分の行を上位区分から順に並べたもの．
// excess は max_credits を超えたため数えなかった単位数で，上位区分の修得単位数からも除く．
function calcCategory(node, courses, parentNames) {
  const names = parentNames === null ? [] : [...parentNames, node.id]
  const members = courses.filter((course) => matchesCategory(course, node.match))
  let earned = members.reduce((sum, course) => sum + course.単位, 0)
  let excess = 0
  let childShortage = 0
  const childRows = []

  for (const child of node.children ?? []) {
    const result = calcCategory(child, members, names)
    excess += result.excess
    childShortage += result.shortage
    childRows.push(...result.rows)
  }

  earned -= excess
  if (node.max_credits != null && earned > node.max_credits) {
    excess += earned - node.max_credits
    earned = node.max_credits
  }

  // 式(1)．min_credits がない区分は 0 とする
  const shortage = Math.max((node.min_credits ?? 0) - earned, childShortage)

  // max_credits だけを持つ区分（情報工学専攻の専攻共通特殊講義）は上限の計算にのみ用い，表には含めない
  const capOnly = node.min_credits == null && node.max_credits != null
  const row = {
    区分: names.length ? names.join('・') : node.id,
    min_credits: node.min_credits ?? null,
    修得単位数: earned,
    不足単位数: shortage,
  }
  const rows = capOnly ? childRows : [row, ...childRows]

  return { shortage, excess, rows }
}

// 学部のみ対象（大学院では呼ばない）．
// records と manualCourses は，現在の学年の時間割（履修状況とデータベースにない科目）．
// term は '春' または '秋'．
export function getRegisteredCredits(database, config, records, manualCourses, term) {
  const registered = sumTermCredits(database, records, manualCourses, term)

  let cap = config.term_credit_cap
  if (term === '秋') {
    const springCredits = sumTermCredits(database, records, manualCourses, '春')
    cap = Math.min(cap, config.annual_credit_cap - springCredits)
  }

  return {
    登録単位数: registered,
    上限: cap,
    残り登録可能単位数: cap - registered,
    登録不足: registered < config.term_credit_min,
  }
}

// records は履修状況，manualCourses はデータベースにない科目（どちらも store のデータ）．
// 修得状況が「修得」と「履修中」の科目を数えるため，時間割の科目をすべて修得した場合の見込みになる．
// 不足単位表の区分は「選択・A・Ⅰ」のように上位区分の名前をつないだもので，
// 5章の卒業・修了必要単位数表と同じく上位区分から順に並べ，合計は最後にする．
export function getShortage(database, config, records, manualCourses) {
  const courses = []
  for (const record of records) {
    if (!COUNTED_STATUSES.includes(record.修得状況)) continue
    const content = getCourseContent(database, toCourseKey(record))
    if (content) courses.push(content)
  }
  for (const course of manualCourses) {
    if (COUNTED_STATUSES.includes(course.修得状況)) courses.push(course)
  }

  const { shortage, rows } = calcCategory(config.requirements, courses, null)
  const [totalRow, ...otherRows] = rows

  return {
    不足単位表: [...otherRows, totalRow],
    '卒業・修了までの不足単位数': shortage,
  }
}

// 設定ファイルの区分を最上位から順にたどり，match にある値を科目区分1～4ごとに集める．
// 例：{ 科目区分1: ['必修', '選択'], 科目区分2: ['A', 'B', 'C'], ... }（値がない科目区分は空の配列）
export function getCategoryOptions(config) {
  const options = { 科目区分1: [], 科目区分2: [], 科目区分3: [], 科目区分4: [] }

  const visit = (node) => {
    for (const [key, value] of Object.entries(node.match ?? {})) {
      options[key] ??= []
      if (!options[key].includes(value)) options[key].push(value)
    }
    for (const child of node.children ?? []) visit(child)
  }
  visit(config.requirements)

  return options
}
