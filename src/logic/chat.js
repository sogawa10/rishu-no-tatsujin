import { getCourseContent, getEarnedCourses, getLabel } from './courseData.js'
import { checkTimetable, planTimetable } from './planner.js'

const UNDERGRADUATE_GRADES = ['A', 'B', 'C', 'D', 'F']
const GRADUATE_GRADES = ['A+', 'A', 'B+', 'B', 'C+', 'C', 'F']
const GRADE_QUESTION = /得点分布|成績|難しい|難しさ|難易度|楽単/u
const PLAN_QUESTION = /時間割(?:の?案)?を?(?:組んで|作って|組みたい|作りたい|提案して)/u
const CHECK_QUESTION =
  /時間割(?:の?案)?を?(?:確認|見直)|あと何単位|不足(?:している)?単位|(?:卒業|修了)(?:は|が)?できる/u
const CHECK_CONTEXT_QUESTION =
  /(?:単位数?|時間割(?:の?案)?|(?:卒業|修了|履修)(?:の?要件)?|履修状況)(?:では|には|は|が|も|で|に|の)?(?:不足|足り|大丈夫)/u
const RECOMMENDATION_QUESTION = /学べる|(?:授業|科目)\s*(?:は|が)\s*(?:ある|ありま(?:す|せん))/u
const COURSE_INFO_QUESTION = /概要|授業内容|教科書|どんな(?:授業|科目|講義)/u
const DISPLAY_TOPIC_QUESTION =
  /(?:概要|授業内容|教科書|得点分布|成績(?:の?評価(?:の?基準)?)?|難易度|難しさ|楽単)について|について(?:は|の)?(?:概要|授業内容|教科書|得点分布|成績|難易度|難しさ|楽単)/u
const ALPHANUMERIC = /[A-Za-z0-9]/u

function normalizeForComparison(text) {
  return text.normalize('NFKC').replace(/\s+/gu, '')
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
    const name = normalizeForComparison(course.科目名)
    const alias = name.replace(/\([^()]*\)/gu, '')
    addCourseName(fullNames, name, course)
    if (alias && alias !== name) addCourseName(aliases, alias, course)
    maxLength = Math.max(maxLength, name.length)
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
    if (exact) exactMatch = { courses: exact, next: end + 1 }
    if (alias) aliasMatch = { courses: alias, next: end + 1 }
  }

  return exactMatch ?? aliasMatch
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
    ラベル: label === 'なし' ? null : label,
  }
}

function splitRecommendationKeywords(searchText) {
  const words = (searchText ?? '').normalize('NFKC').split(/[,、・とや\s]+/u)
  return [...new Set(words.filter(Boolean))]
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

    const name = normalizeForComparison(course.科目名)
    const summary = normalizeForComparison(course.概要 ?? '')
    const matchCount = keywords.filter(
      (keyword) => name.includes(keyword) || summary.includes(keyword),
    ).length
    if (matchCount === 0) continue

    candidates.push({
      courseKey,
      course,
      matchCount,
      matchesName: keywords.some((keyword) => name.includes(keyword)),
    })
  }

  // 同順位なら sort の安定性により，候補を追加したDB順が保たれる．
  candidates.sort(
    (a, b) => b.matchCount - a.matchCount || Number(b.matchesName) - Number(a.matchesName),
  )

  return candidates.slice(0, 5).map(({ courseKey, course }) => ({
    ...courseKey,
    科目名: course.科目名,
    ラベル: getLabel(config, program, course.登録者数 ?? null, course.得点分布 ?? null),
  }))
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

function chatReply(文, 表 = []) {
  return { 文, 表 }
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
    if (ラベル) text.push(`【ラベル】${ラベル}`)
    if (Array.isArray(得点分布)) {
      tables.push({
        表題: '得点分布',
        列: ['評価', '割合'],
        行: 得点分布.map(({ 評価, 割合 }) => [評価, 割合 == null ? '－' : `${割合}%`]),
      })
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
  const course = getCourseContent(database, courseKey)
  return courseDisplayName(course?.科目名 ?? String(courseKey.科目コード), courseKey.クラス)
}

function formatTimetableAnswer(database, result, checking) {
  const { 不足単位表, 追加候補の科目コードの一覧, 代替案 = [] } = result
  const tables = [
    {
      表題: '不足単位表',
      列: ['区分', '必要単位', '修得単位（見込み）', '不足単位'],
      行: 不足単位表.map(({ 区分, min_credits, 修得単位数, 不足単位数 }) => [
        区分,
        displayValue(min_credits),
        修得単位数,
        不足単位数,
      ]),
    },
    {
      表題: '追加候補',
      列: ['科目名', '開講期間', '開講コマ'],
      行: 追加候補の科目コードの一覧.map((courseKey) => {
        const course = getCourseContent(database, courseKey)
        return [
          courseDisplayName(course?.科目名 ?? String(courseKey.科目コード), courseKey.クラス),
          displayValue(course?.開講期間),
          displaySlots(course?.開講コマ),
        ]
      }),
    },
  ]
  if (checking) {
    tables.push({
      表題: '代替案',
      列: ['元の科目', '代替候補'],
      行: 代替案.flatMap(({ 高難易度の科目, 代替候補の科目コードの一覧 }) => {
        const original = nameFromCourseKey(database, 高難易度の科目)
        return 代替候補の科目コードの一覧.map((key) => [original, nameFromCourseKey(database, key)])
      }),
    })
  }
  return chatReply(
    checking ? '現在の時間割の科目をすべて修得した場合の見込みです．' : '今年度の時間割案です．',
    tables,
  )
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
  const normalized = (question ?? '').normalize('NFKC').trim()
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

  const planning = PLAN_QUESTION.test(compact)
  if (planning || CHECK_QUESTION.test(compact) || CHECK_CONTEXT_QUESTION.test(compact)) {
    const planner = planning ? planTimetable : checkTimetable
    const result = planner(
      database,
      config,
      program,
      hasAssignedYear,
      records,
      manualCourses,
      meta.現在の学年,
      meta.現在の時期,
    )
    return formatTimetableAnswer(database, result, !planning)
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
        列: ['科目名', '難易度ラベル'],
        行: courses.map(({ クラス, 科目名, ラベル }) => [
          courseDisplayName(科目名, クラス),
          ラベル === 'なし' ? '' : ラベル,
        ]),
      },
    ])
  }

  if (showGrades || COURSE_INFO_QUESTION.test(compact)) {
    return chatReply('該当する科目を確認できませんでした．科目名を入力してください．')
  }

  const goal = program === '大学院' ? '修了' : '卒業'
  return chatReply(
    `「科目名の概要」「科目名の得点分布」「対話システムを学べる授業は？」「今年の時間割を組んで」「${goal}まであと何単位？」のように質問してください．`,
  )
}
