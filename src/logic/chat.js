import { getCourseContent, getEarnedCourses, getLabel } from './courseData.js'
import { getShortage } from './credits.js'
import { checkTimetable, planTimetable } from './planner.js'

const UNDERGRADUATE_GRADES = ['A', 'B', 'C', 'D', 'F']
const GRADUATE_GRADES = ['A+', 'A', 'B+', 'B', 'C+', 'C', 'F']
const GRADE_QUESTION = /得点分布|成績|難しい|難しさ|難易度|楽単/u
const FREE_DAY_REQUEST =
  /(?<![\d今来先毎翌当])([月火水木金土日](?:曜日?)?(?:(?:[,、・/とやか~〜-]|から|または|もしくは)?[月火水木金土日](?:曜日?)?)*)(?:まで|の両方|のどちらか)?(?:を|は|も)?(?:[空開]け(?:て|たい|た|る|られる)|休みに(?:して|したい))/gu
const FREE_DAY_NEGATION =
  /^(?:(?:[ほ欲]しく|もらいたく|く)は?|(?:わけ|訳)では|(?:必要|つもり)[はが])(?:ない|ありません)|^な(?:[。.!?、,]|$)/u
const ANOTHER_FREE_DAY = /[,、。]([月火水木金土日])(?:曜日?)?も(?:お願い(?:します)?)?[。.!?]*$/u
const PLAN_QUESTION =
  /時間割(?:の?案)?を?(?:組んで|作って|組みたい|作りたい|提案して|考えて(?!い?(?:る|ます|た(?!だ))|みた|みました))/u
const CHECK_QUESTION =
  /^確認して[。.!?]*$|時間割(?:の?案)?を?(?:確認|見直)|(?:時間割(?:の?案)?|これ)で(?:いい|良い|よい|大丈夫|問題ない|いける)(?:です|でしょう|の|か|かな|よ|ね)*[。.!?]*$/u
const CHECK_CONTEXT_QUESTION =
  /(?:時間割(?:の?案)?|履修状況)(?:では|には|は|が|も|で|に|の)?(?:不足|足り|大丈夫|問題(?:は|が)?(?:な[いさ]|ありません)|いけ(?:る|ます|そう))/u
const SHORTAGE_QUESTION =
  /^足りる[。.!?]*$|あと何単位|何単位(?:必要|不足|足り)|不足(?:している)?単位|(?:卒業|修了)(?:は|が)?できる/u
const SHORTAGE_CONTEXT_QUESTION =
  /(?:単位数?|(?:卒業|修了|履修)(?:の?要件)?)(?:では|には|は|が|も|で|に|の)?(?:不足|足り|大丈夫)/u
const RECOMMENDATION_QUESTION = /学べる|(?:授業|科目)\s*(?:は|が)\s*(?:ある|ありま(?:す|せん))/u
const COURSE_INFO_QUESTION = /概要|授業内容|教科書|どんな(?:授業|科目|講義)/u
const DISPLAY_TOPIC_QUESTION =
  /(?:概要|授業内容|教科書|得点分布|成績(?:の?評価(?:の?基準)?)?|難易度|難しさ|楽単)について|について(?:は|の)?(?:概要|授業内容|教科書|得点分布|成績|難易度|難しさ|楽単)/u
const GREETING =
  /^(おはようございます|おはよう|こんにちは|こんばんは|はじめまして)(?=$|[\s、。,.!?])/u
const GREETING_SEPARATOR = /^[\s、。,.!?]+/u
const ALPHANUMERIC = /[A-Za-z0-9]/u
// Unicodeのローマ数字，算用数字，または語尾・括弧の前後に独立したローマ数字を扱う．
const COURSE_NUMBER =
  /[\u2160-\u217f]+|[0-9０-９]+|(?<=[\s(（\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[IVXＩＶＸ]+(?=\s*(?:[()（）]|$))/giu
const ROMAN_VALUES = [
  ['m', 1000],
  ['cm', 900],
  ['d', 500],
  ['cd', 400],
  ['c', 100],
  ['xc', 90],
  ['l', 50],
  ['xl', 40],
  ['x', 10],
  ['ix', 9],
  ['v', 5],
  ['iv', 4],
  ['i', 1],
]

function normalizeForComparison(text) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')
}

function continuesDecimalNumber(name, suffix) {
  return /\d$/u.test(name) && /^\.\d/u.test(suffix)
}

function toRomanNumber(number) {
  if (!Number.isInteger(number) || number < 1 || number > 3999) return ''
  let roman = ''
  for (const [symbol, value] of ROMAN_VALUES) {
    roman += symbol.repeat(Math.floor(number / value))
    number %= value
  }
  return roman
}

function alternateCourseNumber(number) {
  const normalized = normalizeForComparison(number)
  if (/^\d+$/u.test(normalized)) {
    return String(Number(normalized)) === normalized ? toRomanNumber(Number(normalized)) : ''
  }

  let rest = normalized
  let value = 0
  for (const [symbol, amount] of ROMAN_VALUES) {
    while (rest.startsWith(symbol)) {
      value += amount
      rest = rest.slice(symbol.length)
    }
  }
  return toRomanNumber(value) === normalized ? String(value) : ''
}

function courseNameVariants(name) {
  const trimmed = name.trim()
  let variants = ['']
  let end = 0
  for (const match of trimmed.matchAll(COURSE_NUMBER)) {
    const original = normalizeForComparison(match[0])
    const alternate = alternateCourseNumber(match[0])
    const prefix = normalizeForComparison(trimmed.slice(end, match.index))
    const numbers = alternate ? [original, alternate] : [original]
    variants = variants.flatMap((variant) => numbers.map((number) => variant + prefix + number))
    end = match.index + match[0].length
  }
  const suffix = normalizeForComparison(trimmed.slice(end))
  return [...new Set(variants.map((variant) => variant + suffix))]
}

function addCourseName(index, name, course) {
  if (!index.has(name)) index.set(name, [])
  index.get(name).push(course)
}

function indexCourseNames(database) {
  const fullNames = new Map()
  const aliases = new Map()
  let maxLength = 0

  for (const course of database) {
    for (const name of courseNameVariants(course.科目名)) {
      addCourseName(fullNames, name, course)
      maxLength = Math.max(maxLength, name.length)
    }
    const alias = course.科目名.replace(/[(（][^()（）]*[)）]/gu, '')
    if (alias !== course.科目名) {
      for (const name of courseNameVariants(alias)) {
        if (name) addCourseName(aliases, name, course)
        maxLength = Math.max(maxLength, name.length)
      }
    }
  }

  return { fullNames, aliases, maxLength }
}

function findCourseName(words, start, { fullNames, aliases, maxLength }) {
  let name = ''
  let exactMatch
  let aliasMatch

  // 空白を区切りとする入力でも，DB上の複数語の科目名をまとめて照合する．
  for (let end = start; end < words.length; end++) {
    name += normalizeForComparison(words[end][0])
    if (name.length > maxLength) break

    const exact = fullNames.get(name)
    const alias = aliases.get(name)
    if (!exact && !alias) continue
    // 空白で分かれた「1 ． 5」も，小数の途中で科目名と一致させない．
    const suffix = normalizeForComparison(
      `${words[end + 1]?.[0] ?? ''}${words[end + 2]?.[0] ?? ''}`,
    )
    if (continuesDecimalNumber(name, suffix)) continue
    if (exact) exactMatch = { courses: exact, next: end + 1 }
    if (alias) aliasMatch = { courses: alias, next: end + 1 }
  }

  return (aliasMatch?.next ?? 0) > (exactMatch?.next ?? 0) ? aliasMatch : exactMatch
}

// 過去の修得科目を聞き返すときも、一覧の解析と同じ表記ゆれ・別名を扱う。
export function getCourseListCandidates(database, courseName) {
  const name = normalizeForComparison(courseName)
  const { fullNames, aliases } = indexCourseNames(database)
  return fullNames.get(name) ?? aliases.get(name) ?? []
}

function parseClassNumber(value) {
  const number = Number(value)
  return /^\d+$/u.test(value) && Number.isSafeInteger(number) && number > 0 ? number : null
}

function readCourseListClass(words, start) {
  const token = words[start]?.[0].normalize('NFKC') ?? ''
  const match = token.match(/^クラス(?:番号)?:?([\dA-Za-z+./−-].*|)$/u)
  if (!match) return null

  const following = words[start + 1]?.[0].normalize('NFKC') ?? ''
  const separateNumber = !match[1] && /^[-+−]?\d/u.test(following)
  return {
    number: parseClassNumber(separateNumber ? following : match[1]),
    next: start + (separateNumber ? 2 : 1),
  }
}

export function parseCourseList(database, input) {
  const [header, ...lines] = input.split(/\r\n|\n|\r/u)
  const heading = normalizeForComparison(header).match(/^([1-4])年(春|秋)学期$/u)
  const result = {
    学年: heading ? Number(heading[1]) : null,
    学期: heading ? heading[2] : null,
    見つかった科目の科目コードの一覧: [],
    見つからなかった科目名の一覧: [],
    クラスを選ぶ必要がある科目名の一覧: [],
  }
  if (!heading) return result

  const names = indexCourseNames(database)
  for (const line of lines) {
    // 改行やコンマで明示された区切りをまたいで科目名を結合しない．
    for (const entry of line.split(/[,，、]/u)) {
      const words = [...entry.matchAll(/\S+/gu)]
      let start = 0
      while (start < words.length) {
        const match = findCourseName(words, start, names)
        const nameEnd = match?.next ?? start + 1
        const last = words[nameEnd - 1]
        const inputName = entry.slice(words[start].index, last.index + last[0].length)
        const selection = readCourseListClass(words, nameEnd)
        const courses = match?.courses ?? []
        const selected = selection
          ? courses.filter(
              (course) => selection.number !== null && course.クラス === selection.number,
            )
          : courses

        if (selected.length === 1) {
          const [{ 科目コード, クラス }] = selected
          result.見つかった科目の科目コードの一覧.push({ 科目コード, クラス })
        } else if (match) {
          result.クラスを選ぶ必要がある科目名の一覧.push(inputName)
        } else {
          result.見つからなかった科目名の一覧.push(inputName)
        }
        start = selection?.next ?? nameEnd
      }
    }
  }

  return result
}

function formatGradingCriteria(criteria) {
  return (criteria ?? []).map(({ item, weight, note }) => ({
    評価項目: item,
    割合: weight == null ? '－' : `${weight}%`,
    注意事項: note ?? '',
  }))
}

export function getCourseInfo(database, courseKey) {
  const course = getCourseContent(database, courseKey)
  if (!course) return null

  return {
    概要: course.概要 ?? null,
    基本情報: {
      開講期間: course.開講期間 ?? null,
      開講コマ: course.開講コマ?.map(([day, periods]) => [day, periods?.slice() ?? null]) ?? null,
      単位: course.単位 ?? null,
      科目区分: [course.科目区分1, course.科目区分2, course.科目区分3, course.科目区分4].filter(
        (category) => category != null,
      ),
      授業形態: course.授業形態 ?? null,
      担当者: course.担当者?.slice() ?? [],
    },
    成績評価基準: formatGradingCriteria(course.成績評価基準),
    教科書: course.テキスト?.slice() ?? [],
  }
}

export function getGradeInfo(database, config, program, courseKey) {
  const course = getCourseContent(database, courseKey)
  if (!course) return null

  const registeredStudents = course.登録者数 ?? null
  const scores = course.得点分布 ?? null
  const label = getLabel(config, program, registeredStudents, scores)
  const grades = program === '大学院' ? GRADUATE_GRADES : UNDERGRADUATE_GRADES

  return {
    登録者数: registeredStudents,
    得点分布: scores
      ? grades.map((評価) => ({ 評価, 割合: scores[評価] ?? null }))
      : '得点分布のデータがありません．',
    成績評価基準: formatGradingCriteria(course.成績評価基準),
    ラベル: displayLabel(label),
  }
}

function splitRecommendationKeywords(searchText) {
  const words = (searchText ?? '').split(/[,，、・･とや\s]+/u).filter(Boolean)
  const keywords = new Map()
  for (const word of words) {
    // 科目名側には別表記があるため，検索語に番号が複数あるときは組み合わせを展開しない．
    const variants =
      [...word.matchAll(COURSE_NUMBER)].length > 1
        ? [normalizeForComparison(word)]
        : courseNameVariants(word).sort()
    const numbered = variants.length > 1 || /\d$/u.test(variants[0])
    keywords.set(variants.join('\0'), { variants, numbered })
  }
  return [...keywords.values()]
}

function matchesKeyword(text, { variants, numbered }) {
  return variants.some((variant) =>
    numbered ? includesCourseName(text, variant, false) : text.includes(variant),
  )
}

export function recommendCourse(database, config, program, searchText, records) {
  const keywords = splitRecommendationKeywords(searchText)
  if (keywords.length === 0) return []

  // 推薦からは，科目コードとクラスで識別できる修得済み科目だけを参照する．
  const { 修得済み科目コードの一覧 } = getEarnedCourses(records, [])
  const candidates = []

  for (const { 科目コード, クラス } of database) {
    if (
      修得済み科目コードの一覧.some(
        (earned) => earned.科目コード === 科目コード && earned.クラス === クラス,
      )
    ) {
      continue
    }

    const courseKey = { 科目コード, クラス }
    const course = getCourseContent(database, courseKey)
    if (!course) continue

    const names = courseNameVariants(course.科目名)
    const summary = normalizeForComparison(course.概要 ?? '')
    const nameMatches = keywords.map((keyword) =>
      names.some((name) => matchesKeyword(name, keyword)),
    )
    const matchCount = keywords.filter(
      (keyword, index) => nameMatches[index] || matchesKeyword(summary, keyword),
    ).length
    if (matchCount === 0) continue

    candidates.push({
      courseKey,
      course,
      matchCount,
      matchesName: nameMatches.some(Boolean),
    })
  }

  // 同順位なら sort の安定性により，候補を追加したDB順が保たれる．
  candidates.sort(
    (a, b) => b.matchCount - a.matchCount || Number(b.matchesName) - Number(a.matchesName),
  )

  // クラス違いの科目は最初の1件だけを残す
  const codes = new Set()
  const distinct = candidates.filter(({ courseKey: { 科目コード } }) => {
    if (codes.has(科目コード)) return false
    codes.add(科目コード)
    return true
  })

  return distinct.slice(0, 5).map(({ courseKey, course }) => ({
    ...courseKey,
    科目名: course.科目名,
    ラベル: getLabel(config, program, course.登録者数 ?? null, course.得点分布 ?? null),
  }))
}

// 挨拶や「以上」への返答で示す質問の例．科目は概要と得点分布があるものを選ぶ
export function getQuestionExamples(database, config, program) {
  const graduate = program === '大学院'
  const topic = graduate ? 'ネットワーク' : 'プログラミング'
  const hasDetails = (course) => Boolean(course?.概要) && course.得点分布 != null
  const example =
    recommendCourse(database, config, program, topic, [])
      .map((courseKey) => getCourseContent(database, courseKey))
      .find(hasDetails) ?? database.find(hasDetails)
  const name = example?.科目名 ?? '科目名'
  return [
    `${name}の概要を教えて`,
    `${name}の得点分布は？`,
    `${topic}を学べる授業は？`,
    '今年の時間割を組んで',
    '金曜を空けて',
    'この時間割で大丈夫？',
    `${graduate ? '修了' : '卒業'}まであと何単位？`,
  ]
}

function includesCourseName(question, name, omitParentheses) {
  if (!name) return false

  for (
    let start = question.indexOf(name);
    start !== -1;
    start = question.indexOf(name, start + 1)
  ) {
    const previous = question[start - 1] ?? ''
    const suffix = question.slice(start + name.length)
    const next = suffix[0] ?? ''
    if (ALPHANUMERIC.test(name[0]) && ALPHANUMERIC.test(previous)) continue
    // NFKC でローマ数字も英字になるため，IV の I などを拾わない．
    if (ALPHANUMERIC.test(name.at(-1)) && ALPHANUMERIC.test(next)) continue
    if (/^(?:\d|[IVXLCDM]+(?![A-Za-z0-9]))/iu.test(suffix)) continue
    if (continuesDecimalNumber(name, suffix)) continue
    if (omitParentheses && next === '(') continue
    return true
  }
  return false
}

function longestMention(question, names, omitParentheses = false) {
  let length = 0
  let courses = []
  for (const [name, list] of names) {
    if (name.length < length || !includesCourseName(question, name, omitParentheses)) continue
    if (name.length > length) courses = []
    length = name.length
    courses.push(...list)
  }
  return { length, courses }
}

function findMentionedCourses(database, question) {
  const { fullNames, aliases } = indexCourseNames(database)
  const exact = longestMention(question, fullNames)
  const alias = longestMention(question, aliases, true)
  return exact.length >= alias.length ? exact.courses : alias.courses
}

function extractRecommendationText(question) {
  const [topic] = question.split(RECOMMENDATION_QUESTION, 1)
  return topic
    .split('について', 1)[0]
    .split(/(?:けれど(?:も)?|けど)\s*[,、]?\s*/u)
    .at(-1)
    .trim()
    .replace(/(?:を扱う|[をがの])$/u, '')
    .trim()
}

function readClassNumbers(question) {
  const numbers = new Set()
  for (const [, colon, value] of question.matchAll(
    /クラス(?:番号)?\s*(?:(:)\s*)?([-\w.+/−~〜]+(?:(?:\s*(?:[,、・とや]|または)\s*|\s+)\d+)*)?/gu,
  )) {
    if (!colon && !value) continue
    const number = parseClassNumber(value ?? '')
    if (number === null) return null
    numbers.add(number)
  }
  return numbers
}

function chatReply(文, 表 = [], 時間割案 = null) {
  return { 文, 表, 時間割案 }
}

function requestedFreeDays(question) {
  const days = [...question.matchAll(FREE_DAY_REQUEST)]
    .filter((match) => !FREE_DAY_NEGATION.test(question.slice(match.index + match[0].length)))
    .flatMap(([, names]) => names.replace(/曜日?/gu, '').match(/[月火水木金土日]/gu))
  const additionalDay = question.match(ANOTHER_FREE_DAY)?.[1]
  if (days.length && additionalDay) days.push(additionalDay)
  return [...new Set(days)]
}

function displayValue(value) {
  return Array.isArray(value) ? value.join('・') || '－' : (value ?? '－')
}

// 開講コマ（[[月, [1, 2]], [水, [4]]]）を「月1・2，水4」の形にする．集中・インターネットは曜日だけ
function displaySlots(slots) {
  if (!slots?.length) return '－'
  return slots.map(([day, periods]) => (periods ? `${day}${periods.join('・')}` : day)).join('，')
}

function gradingCriteriaTable(criteria) {
  return {
    表題: '成績評価基準',
    列: ['評価項目', '割合', '注意事項'],
    行: criteria.map(({ 評価項目, 割合, 注意事項 }) => [評価項目, 割合, 注意事項]),
  }
}

function courseDisplayName(name, courseClass) {
  return courseClass == null ? name : `${name}（クラス${courseClass}）`
}

function formatCourseAnswer(database, config, program, course, showGrades) {
  const name = courseDisplayName(course.科目名, course.クラス)
  const courseKey = { 科目コード: course.科目コード, クラス: course.クラス }
  const info = showGrades
    ? getGradeInfo(database, config, program, courseKey)
    : getCourseInfo(database, courseKey)

  if (!info) return chatReply(`${name}のデータが見つかりませんでした．`)

  const criteria = gradingCriteriaTable(info.成績評価基準)
  if (showGrades) {
    const { 登録者数, 得点分布, ラベル } = info
    const text = [name]
    const tables = []
    if (登録者数 != null) text.push(`登録者数 ${登録者数}人`)
    if (typeof 得点分布 === 'string') text.push(`【得点分布】${得点分布}`)
    if (Array.isArray(得点分布)) {
      tables.push({
        表題: '得点分布',
        列: ['評価', '割合'],
        行: 得点分布.map(({ 評価, 割合 }) => [評価, 割合 == null ? '－' : `${割合}%`]),
        ラベル,
      })
    } else if (ラベル) {
      text.push(`【ラベル】${ラベル}`)
    }
    return chatReply(text.join('\n'), [...tables, criteria])
  }

  const text = [
    name,
    `【概要】\n${info.概要 ?? '概要のデータがありません．'}`,
    `【教科書】\n${info.教科書.join('\n') || '教科書のデータがありません．'}`,
  ]
  const basic = {
    表題: '基本情報',
    列: ['項目', '内容'],
    行: Object.entries(info.基本情報).map(([item, value]) => [
      item,
      item === '開講コマ' ? displaySlots(value) : displayValue(value),
    ]),
  }
  return chatReply(text.join('\n\n'), [basic, criteria])
}

// planner の候補一覧では科目コードとクラスの組を受け取る．
function nameFromCourseKey(database, courseKey) {
  if (courseKey.科目コード === null) return courseKey.科目名
  const course = getCourseContent(database, courseKey)
  return courseDisplayName(course?.科目名 ?? String(courseKey.科目コード), courseKey.クラス)
}

// 「選択・A・Ⅰ」のような区分の，一番下の区分名
function categoryName(category) {
  return category.split('・').at(-1)
}

// 表に付ける難易度ラベル（付けない場合は null）
function displayLabel(label) {
  return label === 'なし' ? null : label
}

function rowFormat({ 深さ = 0, 強調 = false, ラベル = null }) {
  return { 深さ, 強調, ラベル }
}

function shortageTable(rows) {
  return {
    表題: '不足単位表',
    列: ['区分', '必要単位', '修得単位（見込み）', '不足単位'],
    行: rows.map(({ 区分, min_credits, 修得単位数, 不足単位数 }) => [
      categoryName(区分),
      displayValue(min_credits),
      修得単位数,
      不足単位数,
    ]),
    行の書式: rows.map(({ 区分, 不足単位数 }) =>
      rowFormat({ 深さ: 区分.split('・').length - 1, 強調: 不足単位数 > 0 }),
    ),
  }
}

// 時間割案の科目をすべて修得したときの，不足単位数の変化を伝える文
function planSummary({ database, config, program, records, manualCourses }, additions) {
  const shortage = (rows) =>
    getShortage(database, config, rows, manualCourses)['卒業・修了までの不足単位数']
  const added = additions.map((course) => ({ ...course, 修得状況: '履修中' }))
  return (
    `この案の科目をすべて修得すると，${program === '大学院' ? '修了' : '卒業'}までの不足単位数は` +
    `${shortage(records)}単位から${shortage([...records, ...added])}単位になります．`
  )
}

// 不足単位数が残る一番下の区分（合計は除く）
function lowestShortages(rows) {
  const short = rows.slice(0, -1).filter(({ 不足単位数 }) => 不足単位数 > 0)
  return short.filter(({ 区分 }) => !short.some((row) => row.区分.startsWith(`${区分}・`)))
}

// 時間割の確認の総評
function checkSummary(program, { 不足単位表, 追加候補の一覧, 代替案 }) {
  const goal = program === '大学院' ? '修了' : '卒業'
  const total = 不足単位表.at(-1).不足単位数
  const counts =
    `空きコマに入る追加候補が${追加候補の一覧.length}件，` +
    `高難易度の科目が${代替案.length}件あります．`
  if (total === 0) return `この時間割をすべて修得すれば，${goal}要件を満たします．${counts}`

  const details = lowestShortages(不足単位表)
    .slice(0, 3)
    .map(({ 区分, 不足単位数 }) => `${categoryName(区分)} あと${不足単位数}単位`)
  const breakdown = details.length ? `（${details.join('，')}）` : ''
  return `この時間割をすべて修得すると，${goal}まであと${total}単位です${breakdown}．${counts}`
}

function formatTimetableAnswer(context, result, checking, freeDay) {
  if (freeDay && !Array.isArray(result.外す科目の一覧)) {
    return chatReply('曜日を指定した時間割案を作成できませんでした．')
  }
  const { database, config, program } = context
  const { 不足単位表, 追加候補の一覧, 外す科目の一覧 = [], 代替案 = [] } = result
  const additions = []
  const candidateFormats = []
  const candidateRows = 追加候補の一覧.map((candidate) => {
    const { 科目コード, クラス = null, 理由 } = candidate
    const course = getCourseContent(database, candidate)
    const 学期 = candidate.学期 ?? course?.開講期間 ?? null
    if (学期 === '春' || 学期 === '秋') additions.push({ 科目コード, クラス, 学期 })
    const label = course
      ? getLabel(config, program, course.登録者数 ?? null, course.得点分布 ?? null)
      : null
    candidateFormats.push(rowFormat({ ラベル: displayLabel(label) }))
    return [
      courseDisplayName(course?.科目名 ?? String(科目コード), クラス),
      displayValue(学期),
      displaySlots(course?.開講コマ),
      displayValue(理由),
    ]
  })
  const plan = { 追加する科目の一覧: additions, 外す科目の一覧 }
  const tables = checking ? [shortageTable(不足単位表)] : []
  const lines = [checking ? checkSummary(program, result) : '今年度の時間割案です．']
  if (freeDay) {
    lines[0] = `${freeDay}曜日を空けるための時間割案です．`
    const keptNames = result.外せない科目名の一覧
    if (!Array.isArray(keptNames)) {
      lines.push('必修科目や登録必須の科目は外せないため，指定した曜日に残ることがあります．')
    } else if (keptNames.length) {
      lines.push(`次の科目は必修または登録必須の区分のため外せません：${keptNames.join('，')}`)
    }
    tables.push({
      表題: '外す科目',
      列: ['科目名', '学期'],
      行: 外す科目の一覧.map((course) => [nameFromCourseKey(database, course), course.学期]),
    })
  }
  tables.push({
    表題: '追加候補',
    列: ['科目名', '開講期間', '開講コマ', '理由'],
    行: candidateRows,
    行の書式: candidateFormats,
  })
  if (additions.length < candidateRows.length) {
    lines.push('学期を確認できない追加候補は，登録用の案から除いています．')
  }
  if (!additions.length && !外す科目の一覧.length) {
    lines.push('この案で追加・除外する科目はありません．')
  }
  if (!checking) {
    if (!freeDay && additions.length) lines.push(planSummary(context, additions))
    return chatReply(lines.join('\n'), tables, plan)
  }

  const alternativeRows = 代替案.flatMap(({ 高難易度の科目, 代替候補の一覧 }) => {
    if (!代替候補の一覧.length) return []
    const original = nameFromCourseKey(database, 高難易度の科目)
    return 代替候補の一覧.map((candidate) => [
      original,
      nameFromCourseKey(database, candidate),
      displayValue(candidate.理由),
    ])
  })
  if (alternativeRows.length) {
    tables.push({
      表題: '代替案',
      列: ['元の科目', '代替候補', '理由'],
      行: alternativeRows,
    })
  } else {
    lines.push('代替候補となる科目はありません．')
  }
  return chatReply(lines.join('\n'), tables, plan)
}

export function answerChat(
  database,
  config,
  program,
  hasAssignedYear,
  question,
  meta,
  records,
  manualCourses,
) {
  const input = (question ?? '').normalize('NFKC').trim()
  const greeting = input.match(GREETING)?.[0]
  const normalized = greeting ? input.slice(greeting.length).replace(GREETING_SEPARATOR, '') : input
  if (greeting && !normalized) {
    return chatReply(
      `${greeting}．履修について，以下のような質問ができます．\n\n${getQuestionExamples(
        database,
        config,
        program,
      )
        .map((example) => `・${example}`)
        .join('\n')}`,
    )
  }
  const compact = normalizeForComparison(normalized)
  const mentioned = compact ? findMentionedCourses(database, compact) : []
  const showGrades = GRADE_QUESTION.test(compact)

  if (mentioned.length) {
    const classes = readClassNumbers(normalized)
    const selected = classes?.size
      ? mentioned.filter((course) => classes.has(course.クラス))
      : mentioned
    if (classes && classes.size <= 1 && selected.length === 1)
      return formatCourseAnswer(database, config, program, selected[0], showGrades)

    const options = mentioned.map((course) => courseDisplayName(course.科目名, course.クラス))
    const prompt = classes
      ? '該当する候補から科目名とクラスを指定してください．'
      : 'クラス番号は正の整数で1つ指定してください．'
    return chatReply(`${prompt}\n${options.join('\n')}`)
  }

  const days = requestedFreeDays(compact)
  if (days.length > 1 || days[0] === '日') {
    return chatReply('空ける曜日は，月曜日から土曜日の中で1つだけ指定してください．')
  }
  const freeDay = days[0] ?? null
  const planning = freeDay !== null || PLAN_QUESTION.test(compact)
  if (!planning && (SHORTAGE_QUESTION.test(compact) || SHORTAGE_CONTEXT_QUESTION.test(compact))) {
    const { 不足単位表 } = getShortage(database, config, records, manualCourses)
    return chatReply('現在の時間割の科目をすべて修得した場合の不足単位です．', [
      shortageTable(不足単位表),
    ])
  }

  if (planning || CHECK_QUESTION.test(compact) || CHECK_CONTEXT_QUESTION.test(compact)) {
    const args = [
      database,
      config,
      program,
      hasAssignedYear,
      records,
      manualCourses,
      meta.現在の学年,
      meta.現在の時期,
    ]
    const result = planning ? planTimetable(...args, freeDay) : checkTimetable(...args)
    const context = { database, config, program, records, manualCourses }
    return formatTimetableAnswer(context, result, !planning, freeDay)
  }

  if (
    RECOMMENDATION_QUESTION.test(normalized) ||
    (normalized.includes('について') && !DISPLAY_TOPIC_QUESTION.test(compact))
  ) {
    const searchText = extractRecommendationText(normalized)
    if (!searchText) return chatReply('学びたい内容やキーワードを入力してください．')
    const courses = recommendCourse(database, config, program, searchText, records)
    if (!courses.length) return chatReply('その内容に合う未修得の科目が見つかりませんでした．')
    return chatReply('学びたい内容に合う未修得の科目です．', [
      {
        表題: '推薦科目',
        列: ['科目名'],
        行: courses.map(({ クラス, 科目名 }) => [courseDisplayName(科目名, クラス)]),
        行の書式: courses.map(({ ラベル }) => rowFormat({ ラベル: displayLabel(ラベル) })),
      },
    ])
  }

  if (showGrades || COURSE_INFO_QUESTION.test(compact)) {
    return chatReply('該当する科目を確認できませんでした．科目名を入力してください．')
  }

  return chatReply(
    `${getQuestionExamples(database, config, program)
      .map((example) => `「${example}」`)
      .join('')}のように質問してください．`,
  )
}
