import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mock, test } from 'node:test'
import { load } from 'js-yaml'

const getCourseContentMock = mock.fn(
  (database, { 科目コード, クラス }) =>
    database.find((row) => row.科目コード === 科目コード && row.クラス === クラス) ?? null,
)
const getEarnedCoursesMock = mock.fn(() => ({
  修得済み科目コードの一覧: [],
  修得済みのデータベースにない科目の一覧: [],
}))
const getLabelMock = mock.fn(() => 'なし')
const emptyTimetablePlan = {
  不足単位表: [],
  追加候補の一覧: [],
  外す科目の一覧: [],
  外せない科目名の一覧: [],
}
const planTimetableMock = mock.fn(() => emptyTimetablePlan)
const noShortage = { 区分: '合計', min_credits: 128, 修得単位数: 128, 不足単位数: 0 }
const checkTimetableMock = mock.fn(() => ({
  不足単位表: [noShortage],
  追加候補の一覧: [],
  代替案: [],
}))

// node --experimental-test-module-mocks --test src/logic/chat.test.js
// package.json が対応する Node.js 22.18 と 24.12 で使える namedExports を用いる．
mock.module('./courseData.js', {
  namedExports: {
    getCourseContent: getCourseContentMock,
    getEarnedCourses: getEarnedCoursesMock,
    getLabel: getLabelMock,
  },
})
mock.module('./planner.js', {
  namedExports: { planTimetable: planTimetableMock, checkTimetable: checkTimetableMock },
})
const { getShortage } = await import('./credits.js')
const getShortageMock = mock.fn(() => ({ 不足単位表: [] }))
mock.module('./credits.js', {
  namedExports: { getShortage: getShortageMock },
})
const {
  parseCourseList,
  getCourseListCandidates,
  getCourseInfo,
  getGradeInfo,
  recommendCourse,
  getQuestionExamples,
  answerChat,
} = await import('./chat.js')

const course = (科目名, 科目コード, クラス = null) => Object.freeze({ 科目名, 科目コード, クラス })
const key = (科目コード, クラス = null) => ({ 科目コード, クラス })
const database = Object.freeze([
  course('情報処理Ⅰ', 101),
  course('プログラミング（基礎）', 102),
  course('プログラミング', 103),
  course('画像処理（応用）', 104, 2),
  course('宗教学（１）', 105),
  course('宗教学（２）', 106),
  course('研究演習', 107, 1),
  course('研究演習', 107, 2),
  course('Data', 108),
  course('Data Science', 109),
  course('English Seminar', 110, 1),
  course('English Seminar', 110, 2),
])

const readDatabase = (name) =>
  JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), 'utf8'))

test('全角・半角，科目名の中と行の前後の空白，改行の種類，空の行を吸収する', () => {
  const input =
    ' ２ 年　秋 学期 \r\n 情報　処理 I\r\n\r\n画像処理　\nﾌﾟﾛｸﾞﾗﾐﾝｸﾞ(基礎) \n　\n画像処理\n'
  assert.deepEqual(parseCourseList(database, input), {
    学年: 2,
    学期: '秋',
    見つかった科目の科目コードの一覧: [key(101), key(104, 2), key(102), key(104, 2)],
    見つからなかった科目名の一覧: [],
    クラスを選ぶ必要がある科目名の一覧: [],
  })
})

test('括弧を省略した名前より同じ表記の完全一致を優先する', () => {
  const parsed = parseCourseList(database, '1年春学期\nプログラミング')
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(103)])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, [])
})

test('括弧省略で一意に一致した科目はクラスも返す', () => {
  const parsed = parseCourseList(database, '1年春学期\n画像処理')
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(104, 2)])
})

test('括弧省略で複数の科目になる場合は選ばず，括弧込みの一致を認める', () => {
  const parsed = parseCourseList(database, '1年春学期\n宗教学\n宗教学(2)\n宗教学（３）')
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(106)])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, ['宗教学（３）'])
  assert.deepEqual(parsed.クラスを選ぶ必要がある科目名の一覧, ['宗教学'])
})

test('同名・同一コードの複数クラスと別コードの同名科目を確定しない', () => {
  const sameName = [...database, course('研究演習', 201), course('情報処理Ⅰ', 202)]
  const parsed = parseCourseList(sameName, '1年春学期\n研究演習\n情報処理I')
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, [])
  assert.deepEqual(parsed.クラスを選ぶ必要がある科目名の一覧, ['研究演習', '情報処理I'])
})

test('空白を含む英語名は，前方が別の科目名でも1行全体で照合する', () => {
  const parsed = parseCourseList(database, '1年春学期\nＤａｔａ　Science\n情報処理Ⅰ')
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(109), key(101)])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, [])
})

test('曖昧な複数語の科目名は入力の表記を維持して返す', () => {
  const parsed = parseCourseList(database, '1年春学期\nEnglish　 Seminar\n情報処理Ⅰ')
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(101)])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, [])
  assert.deepEqual(parsed.クラスを選ぶ必要がある科目名の一覧, ['English　 Seminar'])
})

test('1行を1科目とし，空白やコンマでは区切らず，改行をまたいで結合しない', () => {
  const lines = ['Data,Science', 'Data 情報処理Ⅰ', 'Data', 'Science', '研究演習、Data']
  const parsed = parseCourseList(database, `1年春学期\n${lines.join('\n')}`)
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(108)])
  assert.deepEqual(
    parsed.見つからなかった科目名の一覧,
    lines.filter((line) => line !== 'Data'),
  )
  assert.deepEqual(parsed.クラスを選ぶ必要がある科目名の一覧, [])
})

test('1行目が学年だけの場合は，学期をnullで返す', () => {
  for (const heading of ['1年', ' １ 年 ']) {
    assert.deepEqual(
      parseCourseList(
        database,
        `${heading}\n情報処理Ⅰ\nAcademic English for Science 2\n研究演習 クラス 2\n研究演習`,
      ),
      {
        学年: 1,
        学期: null,
        見つかった科目の科目コードの一覧: [key(101), key(107, 2)],
        見つからなかった科目名の一覧: ['Academic English for Science 2'],
        クラスを選ぶ必要がある科目名の一覧: ['研究演習'],
      },
    )
  }
})

test('DBにない科目名を入力順と表記を保って返す', () => {
  const parsed = parseCourseList(database, '1年秋学期\n架空科目Ａ\n情報処理I\n架空　科目Ｂ クラス2')
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(101)])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, ['架空科目Ａ', '架空　科目Ｂ クラス2'])
})

test('先頭行が読めない場合は科目を確定しない', () => {
  const invalidHeadings = [
    '',
    '0年春学期',
    '5年秋学期',
    '1年夏学期',
    '秋学期',
    '1年春学期の科目',
    '年',
    '5年',
    '1年生',
  ]
  for (const heading of invalidHeadings) {
    assert.deepEqual(parseCourseList(database, `${heading}\n情報処理Ⅰ`), {
      学年: null,
      学期: null,
      見つかった科目の科目コードの一覧: [],
      見つからなかった科目名の一覧: [],
      クラスを選ぶ必要がある科目名の一覧: [],
    })
  }
})

test('有効な先頭行だけの入力や空のDBを扱う', () => {
  assert.deepEqual(parseCourseList(database, '4年秋学期\n  \n　\n'), {
    学年: 4,
    学期: '秋',
    見つかった科目の科目コードの一覧: [],
    見つからなかった科目名の一覧: [],
    クラスを選ぶ必要がある科目名の一覧: [],
  })
  assert.deepEqual(parseCourseList([], '1年春学期\n情報処理Ⅰ').見つからなかった科目名の一覧, [
    '情報処理Ⅰ',
  ])
})

test('実DBのインテリジェント情報工学科と同志社科目をまとめて照合できる', () => {
  const catalog = [...readDatabase('intelligent'), ...readDatabase('doshisha')]
  const parsed = parseCourseList(catalog, '１年春学期\n情報工学概論 I\n宗教学(1)')
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(11610003)])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, [])
  assert.deepEqual(parsed.クラスを選ぶ必要がある科目名の一覧, ['宗教学(1)'])
})

test('実DBの情報システムデザイン学科で全角英数とローマ数字を照合できる', () => {
  const parsed = parseCourseList(
    readDatabase('systemDesign'),
    '１年春学期\nプログラミングJava I\n論理回路',
  )
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(11615003), key(11615002)])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, [])
})

test('実DBの情報工学専攻で英語名を丸ごと照合し，同名のクラスを自動選択しない', () => {
  const parsed = parseCourseList(
    readDatabase('infoEngineering'),
    '１年秋学期\nAdvanced Nature-Inspired Computing\n知識情報処理特論\n大学院特別講義1',
  )
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(31610040), key(31610022)])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, [])
  assert.deepEqual(parsed.クラスを選ぶ必要がある科目名の一覧, ['大学院特別講義1'])
})

test('実DBでクラスの未指定・明示指定・存在しない番号と未登録科目を区別する', () => {
  const catalog = readDatabase('infoEngineering')
  for (const [suffix, found, needsClass] of [
    ['', [], ['大学院特別講義１']],
    [' クラス2', [key(31600001, 2)], []],
    [' クラス99', [], ['大学院特別講義１']],
    [' クラス２．５', [], ['大学院特別講義１']],
  ]) {
    const input = `1年秋学期\n大学院特別講義１${suffix}\n架空科目`
    assert.deepEqual(parseCourseList(catalog, input), {
      学年: 1,
      学期: '秋',
      見つかった科目の科目コードの一覧: found,
      見つからなかった科目名の一覧: ['架空科目'],
      クラスを選ぶ必要がある科目名の一覧: needsClass,
    })
  }
})

test('空白を含む英語科目のクラス番号を読み，次の行の科目に影響しない', () => {
  const input = '1年秋学期\nEnglish　Seminar クラス ２\nData Science\n研究演習 クラス\n情報処理Ⅰ'
  const parsed = parseCourseList(database, input)
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [key(110, 2), key(109), key(101)])
  assert.deepEqual(parsed.クラスを選ぶ必要がある科目名の一覧, ['研究演習'])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, [])
})

test('getCourseInfoは概要の原文と改行を維持し，基本情報と評価基準を整える', () => {
  const gradingCriteria = Object.freeze([
    Object.freeze({ item: 'レポート', weight: 100, note: '数値の根拠を書く' }),
    Object.freeze({ item: '演習', weight: null, note: null }),
    Object.freeze({ item: '参考課題', weight: 0, note: '' }),
  ])
  const textbooks = Object.freeze(['教科書A'])
  const registeredCourse = Object.freeze({
    ...key(104, 2),
    概要: '  1行目\n\n2行目  ',
    開講期間: '秋',
    開講コマ: Object.freeze([Object.freeze(['水', Object.freeze([2, 3])])]),
    単位: 2,
    科目区分1: '選択',
    科目区分2: 'A',
    科目区分3: 'Ⅰ',
    科目区分4: '2',
    授業形態: '面接',
    担当者: Object.freeze(['担当者A']),
    成績評価基準: gradingCriteria,
    テキスト: textbooks,
  })
  const catalog = [key(104, 1), registeredCourse]
  const identifier = key(104, 2)
  const actual = getCourseInfo(catalog, identifier)
  assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, identifier])
  assert.deepEqual(actual, {
    概要: registeredCourse.概要,
    基本情報: {
      開講期間: '秋',
      開講コマ: [['水', [2, 3]]],
      単位: 2,
      科目区分: ['選択', 'A', 'Ⅰ', '2'],
      授業形態: '面接',
      担当者: ['担当者A'],
    },
    成績評価基準: [
      { 評価項目: 'レポート', 割合: '100%', 注意事項: '数値の根拠を書く' },
      { 評価項目: '演習', 割合: '－', 注意事項: '' },
      { 評価項目: '参考課題', 割合: '0%', 注意事項: '' },
    ],
    教科書: ['教科書A'],
  })
  assert.notStrictEqual(actual.教科書, textbooks)
})

test('getCourseInfoはnullや空配列を持つ科目も返せる', () => {
  const catalog = [
    {
      ...key(104, 2),
      概要: null,
      開講コマ: [],
      科目区分1: '選択',
      科目区分2: null,
      成績評価基準: null,
      テキスト: [],
    },
    { ...key(105), 概要: '', 成績評価基準: [], テキスト: null },
  ]
  assert.deepEqual(getCourseInfo(catalog, key(104, 2)), {
    概要: null,
    基本情報: {
      開講期間: null,
      開講コマ: [],
      単位: null,
      科目区分: ['選択'],
      授業形態: null,
      担当者: [],
    },
    成績評価基準: [],
    教科書: [],
  })
  const second = getCourseInfo(catalog, key(105))
  assert.equal(second.概要, '')
  assert.deepEqual(second.成績評価基準, [])
  assert.deepEqual(second.教科書, [])
})

test('どちらの関数も存在しない科目・クラスをnullで返す', () => {
  const catalog = [key(104, 2)]
  const callsBefore = getLabelMock.mock.callCount()
  assert.equal(getCourseInfo(catalog, key(104, 1)), null)
  assert.equal(getGradeInfo(catalog, {}, '学部', key(999)), null)
  assert.equal(getLabelMock.mock.callCount(), callsBefore)
})

test('getGradeInfoは評価順を整え，難易度判定とその引数を依存先に任せる', () => {
  const scores = Object.freeze({ F: 0, B: 12.5, D: 0, A: 75, C: 12.5, 他: 0 })
  const config = Object.freeze({ label_thresholds: {} })
  const identifier = key(104, 2)
  const catalog = [
    {
      ...identifier,
      登録者数: 40,
      得点分布: scores,
      評点平均値: 3.8,
      成績評価基準: [{ item: '試験', weight: null, note: null }],
    },
  ]
  getLabelMock.mock.mockImplementationOnce(() => 'おすすめ')
  assert.deepEqual(getGradeInfo(catalog, config, '学部', identifier), {
    登録者数: 40,
    得点分布: [
      { 評価: 'A', 割合: 75 },
      { 評価: 'B', 割合: 12.5 },
      { 評価: 'C', 割合: 12.5 },
      { 評価: 'D', 割合: 0 },
      { 評価: 'F', 割合: 0 },
    ],
    成績評価基準: [{ 評価項目: '試験', 割合: '－', 注意事項: '' }],
    ラベル: 'おすすめ',
  })
  assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, identifier])
  const args = getLabelMock.mock.calls.at(-1).arguments
  assert.deepEqual(args, [config, '学部', 40, scores])
  assert.strictEqual(args[3], scores)
})

test('大学院の得点分布で，0％・null・キーのない区分を区別して返す', () => {
  const catalog = [
    {
      ...key(201),
      登録者数: 21,
      得点分布: { 'A+': 0, A: 50, 'B+': null, B: 50, C: 0, F: 0 },
      成績評価基準: [],
    },
  ]
  const actual = getGradeInfo(catalog, {}, '大学院', key(201))
  assert.deepEqual(actual.得点分布, [
    { 評価: 'A+', 割合: 0 },
    { 評価: 'A', 割合: 50 },
    { 評価: 'B+', 割合: null },
    { 評価: 'B', 割合: 50 },
    { 評価: 'C+', 割合: null },
    { 評価: 'C', 割合: 0 },
    { 評価: 'F', 割合: 0 },
  ])
  assert.equal(actual.ラベル, null)
})

test('得点分布がない場合は，0人と登録者数不明の違いを維持する', () => {
  const catalog = [
    { ...key(201), 登録者数: 0, 得点分布: null, 成績評価基準: null },
    { ...key(202) },
  ]
  const config = {}
  for (const [code, count] of [
    [201, 0],
    [202, null],
  ]) {
    getLabelMock.mock.mockImplementationOnce(() => 'データ不足')
    assert.deepEqual(getGradeInfo(catalog, config, '大学院', key(code)), {
      登録者数: count,
      得点分布: '得点分布のデータがありません．',
      成績評価基準: [],
      ラベル: 'データ不足',
    })
    assert.deepEqual(getLabelMock.mock.calls.at(-1).arguments, [config, '大学院', count, null])
  }
})

test('実DBの学部2学科で概要と評価区分A・B・C・D・Fを確認する', () => {
  for (const [department, code, count, aRate] of [
    ['intelligent', 11610090, 79, 50.6],
    ['systemDesign', 11615021, 80, 41.3],
  ]) {
    const catalog = readDatabase(department)
    const original = catalog.find((row) => row.科目コード === code)
    const info = getCourseInfo(catalog, key(code))
    assert.equal(info.概要, original.概要)
    assert.deepEqual(info.教科書, original.テキスト ?? [])
    const grade = getGradeInfo(catalog, {}, '学部', key(code))
    assert.equal(grade.登録者数, count)
    assert.deepEqual(
      grade.得点分布.map(({ 評価 }) => 評価),
      ['A', 'B', 'C', 'D', 'F'],
    )
    assert.deepEqual(grade.得点分布[0], { 評価: 'A', 割合: aRate })
  }
})

test('実DBの情報工学専攻で概要・評価基準と得点分布を確認する', () => {
  const catalog = readDatabase('infoEngineering')
  const identifier = key(31610022)
  const original = catalog.find((row) => row.科目コード === identifier.科目コード)
  const info = getCourseInfo(catalog, identifier)
  assert.equal(info.概要, original.概要)
  assert.deepEqual(info.基本情報.開講コマ, [['水', [3]]])
  const grade = getGradeInfo(catalog, {}, '大学院', identifier)
  assert.equal(grade.登録者数, 25)
  assert.deepEqual(grade.得点分布[0], { 評価: 'A+', 割合: 28 })
  assert.deepEqual(grade.得点分布[3], { 評価: 'B', 割合: 0 })
  assert.deepEqual(info.成績評価基準, grade.成績評価基準)
})

test('実DBの組込みシステム特論では人数と評価基準が残り，得点分布は非公開で返る', () => {
  const catalog = readDatabase('infoEngineering')
  getLabelMock.mock.mockImplementationOnce(() => 'データ不足')
  const actual = getGradeInfo(catalog, {}, '大学院', key(31610003))
  assert.equal(actual.登録者数, 8)
  assert.equal(actual.得点分布, '得点分布のデータがありません．')
  assert.equal(actual.成績評価基準.length, 3)
  assert.equal(actual.ラベル, 'データ不足')
})

test('実DBの同志社科目でクラスに対応する人数を返す', () => {
  const catalog = [...readDatabase('intelligent'), ...readDatabase('doshisha')]
  assert.equal(getGradeInfo(catalog, {}, '学部', key(16002334, 1)).登録者数, 126)
  assert.equal(getGradeInfo(catalog, {}, '学部', key(16002334, 2)).登録者数, 69)
})

test('単一キーワードを科目名と概要から探し，科目名の一致を先に返す', () => {
  const catalog = [
    { ...course('応用演習', 101), 概要: 'データ分析を扱う' },
    { ...course('データ分析', 102), 概要: null },
    { ...course('基礎演習', 103), テキスト: ['データ分析入門'] },
  ]
  assert.deepEqual(recommendCourse(catalog, {}, '学部', 'データ分析', []), [
    { ...key(102), 科目名: 'データ分析', ラベル: 'なし' },
    { ...key(101), 科目名: '応用演習', ラベル: 'なし' },
  ])
})

test('指定の区切りで検索語を分け，全角・半角や概要中の空白と改行を吸収する', () => {
  const catalog = [
    { ...course('講義A', 101), 概要: 'Ｃ＋＋と機械\n学習を扱う' },
    { ...course('講義B', 102), 概要: 'データ分析を扱う' },
    { ...course('講義C', 103), 概要: '信号処理を扱う' },
    { ...course('講義D', 104), 概要: '画像　処理を扱う' },
  ]
  const query = 'C++や機械学習，　データ分析、信号処理･画像処理 と　無関係'
  const result = recommendCourse(catalog, {}, '学部', query, [])
  assert.deepEqual(
    result.map(({ 科目コード, クラス }) => ({ 科目コード, クラス })),
    [key(101), key(102), key(103), key(104)],
  )
})

test('一致語数，科目名への一致，DB順の順に推薦順位を決める', () => {
  const catalog = Object.freeze([
    { ...course('概要照合', 102), 概要: '画像と学習を扱う' },
    { ...course('画像解析', 103), 概要: '画像と学習を扱う' },
    { ...course('画像学習', 104), 概要: '' },
    { ...course('基礎講義', 101), 概要: '画像，学習，信号を扱う' },
    course('信号演習', 105),
  ])
  const result = recommendCourse(catalog, {}, '学部', '画像 学習 信号', [])
  assert.deepEqual(
    result.map(({ 科目コード, クラス }) => ({ 科目コード, クラス })),
    [key(101), key(103), key(104), key(102), key(105)],
  )
})

test('同じ検索語が繰り返されても一致語数は増やさない', () => {
  const catalog = [course('機械学習', 101), course('画像解析', 102)]
  const result = recommendCourse(catalog, {}, '学部', '機械学習 画像 画像', [])
  assert.deepEqual(
    result.map(({ 科目コード, クラス }) => ({ 科目コード, クラス })),
    [key(101), key(102)],
  )
})

test('修得済みの識別子だけを除外し，同一コードの別クラスを残す', () => {
  const catalog = [course('演習', 101, 1), course('演習', 101, 2), course('特別演習', 102)]
  const records = [
    { ...key(101, 1), 修得状況: '修得' },
    { ...key(101, 2), 修得状況: '履修中' },
  ]
  getEarnedCoursesMock.mock.mockImplementationOnce(() => ({
    修得済み科目コードの一覧: [key(101, 1)],
    修得済みのデータベースにない科目の一覧: [],
  }))
  const result = recommendCourse(catalog, {}, '学部', '演習', records)
  assert.deepEqual(
    result.map(({ 科目コード, クラス }) => ({ 科目コード, クラス })),
    [key(101, 2), key(102)],
  )
  assert.deepEqual(getEarnedCoursesMock.mock.calls.at(-1).arguments, [records, []])
})

test('同じ科目コードのクラス違いは最初の1件だけを推薦し，その後で5件に絞る', () => {
  const catalog = [
    course('演習A', 101, 1),
    course('演習A', 101, 2),
    course('演習A', 101, 3),
    ...Array.from({ length: 5 }, (_, index) => course('演習B', index + 201)),
  ]
  const result = recommendCourse(catalog, {}, '学部', '演習', [])
  assert.deepEqual(
    result.map(({ 科目コード, クラス }) => ({ 科目コード, クラス })),
    [key(101, 1), key(201), key(202), key(203), key(204)],
  )
})

test('質問の例は，推薦順で最初の概要と得点分布がある科目と課程に合わせて作る', () => {
  const scores = { A: 50 }
  const catalog = [
    { ...course('線形代数学Ⅰ', 101), 概要: '行列', 得点分布: scores },
    { ...course('プログラミングⅠ', 102), 概要: '基礎', 得点分布: null },
    { ...course('プログラミングⅡ', 103), 概要: null, 得点分布: scores },
    { ...course('プログラミングⅢ', 104), 概要: '応用', 得点分布: scores },
  ]
  assert.deepEqual(getQuestionExamples(catalog, {}, '学部'), [
    'プログラミングⅢの概要を教えて',
    'プログラミングⅢの得点分布は？',
    'プログラミングを学べる授業は？',
    '今年の時間割を組んで',
    '金曜を空けて',
    'この時間割で大丈夫？',
    '卒業まであと何単位？',
  ])
  const graduate = getQuestionExamples(catalog, {}, '大学院')
  assert.equal(graduate[0], '線形代数学Ⅰの概要を教えて')
  assert.equal(graduate[2], 'ネットワークを学べる授業は？')
  assert.equal(graduate.at(-1), '修了まであと何単位？')
})

test('実DBの3学科・専攻で，質問の例に使う科目を選ぶ', () => {
  for (const [department, program, name] of [
    ['intelligent', '学部', 'ＣプログラミングⅠ'],
    ['systemDesign', '学部', 'プログラミングＪａｖａⅠ'],
    ['infoEngineering', '大学院', '計算機アーキテクチャ特論'],
  ]) {
    const catalog = readDatabase(department)
    if (program === '学部') catalog.push(...readDatabase('doshisha'))
    assert.equal(getQuestionExamples(catalog, {}, program)[0], `${name}の概要を教えて`)
  }
})

test('6件以上の候補から上位5件を返し，採用した科目だけのラベルを取得する', () => {
  const catalog = Array.from({ length: 7 }, (_, index) => course('演習', index + 101))
  const labelCallsBefore = getLabelMock.mock.callCount()
  const result = recommendCourse(catalog, {}, '学部', '演習', [])
  assert.deepEqual(
    result.map(({ 科目コード, クラス }) => ({ 科目コード, クラス })),
    [key(101), key(102), key(103), key(104), key(105)],
  )
  assert.equal(getLabelMock.mock.callCount() - labelCallsBefore, 5)
})

test('検索結果がなければ空配列を返す', () => {
  const catalog = [{ ...course('信号', 101), 概要: '処理' }]
  assert.deepEqual(recommendCourse(catalog, {}, '学部', '信号処理', []), [])
})

test('空の検索文や区切りだけの入力では依存先を呼ばず空配列を返す', () => {
  const earnedCallsBefore = getEarnedCoursesMock.mock.callCount()
  const contentCallsBefore = getCourseContentMock.mock.callCount()
  for (const query of ['', '　， 、・とや\n']) {
    assert.deepEqual(recommendCourse(database, {}, '学部', query, []), [])
  }
  assert.equal(getEarnedCoursesMock.mock.callCount(), earnedCallsBefore)
  assert.equal(getCourseContentMock.mock.callCount(), contentCallsBefore)
})

test('実DBで成績分布なしの科目も候補に残し，公開人数を難易度判定に渡す', () => {
  const config = {}
  const catalog = readDatabase('infoEngineering')
  getLabelMock.mock.mockImplementationOnce(() => 'データ不足')
  const [result] = recommendCourse(catalog, config, '大学院', '組込みシステム特論', [])
  assert.deepEqual(result, {
    ...key(31610003),
    科目名: '組込みシステム特論',
    ラベル: 'データ不足',
  })
  assert.deepEqual(getLabelMock.mock.calls.at(-1).arguments, [config, '大学院', 8, null])
})

test('番号付き科目の推薦は科目名を優先し，概要で同じ番号に言及する科目も残す', () => {
  const catalog = readDatabase('intelligent')
  for (const query of ['CプログラミングI', 'ｃプログラミング１']) {
    const result = recommendCourse(catalog, {}, '学部', query, [])
    assert.deepEqual(
      result.map(({ 科目コード, クラス }) => ({ 科目コード, クラス })),
      [key(11610090), key(11610091)],
    )
  }
})

test('情報システムデザイン学科の実DBで科目名を検索する', () => {
  const catalog = readDatabase('systemDesign')
  assert.deepEqual(recommendCourse(catalog, {}, '学部', '計算機構成論', []), [
    { ...key(11615001), 科目名: '計算機構成論', ラベル: 'なし' },
  ])
})

test('情報工学専攻の実DBで概要だけに含まれる語から検索する', () => {
  const catalog = readDatabase('infoEngineering')
  assert.deepEqual(recommendCourse(catalog, {}, '大学院', '対話システム', []), [
    { ...key(31610022), 科目名: '知識情報処理特論', ラベル: 'なし' },
  ])
})

const ask = (catalog, question, program = '学部') =>
  answerChat(catalog, {}, program, program === '学部', question, {}, [], [])

test('単独の挨拶に挨拶と実在科目・課程に合った質問例を返す', () => {
  const catalog = [{ ...course('知識情報処理特論', 101), 概要: '概要', 得点分布: { A: 50 } }]
  for (const greeting of [
    'こんにちは',
    'こんばんは',
    'おはよう',
    'おはようございます',
    'はじめまして',
  ]) {
    const answer = ask(catalog, ` ${greeting}！ `, '大学院')
    assert.ok(answer.文.startsWith(`${greeting}．`))
    assert.match(answer.文, /知識情報処理特論の概要を教えて/u)
    assert.match(answer.文, /この時間割で大丈夫？/u)
    assert.match(answer.文, /修了まであと何単位？/u)
    assert.deepEqual(answer.表, [])
  }
  assert.match(ask(catalog, 'こんにちは').文, /\n・金曜を空けて\n/u)
  assert.match(ask([], 'こんにちは').文, /卒業まであと何単位？/u)
})

test('挨拶に続く時間割の依頼・科目の質問・推薦を処理する', () => {
  const catalog = [{ ...course('基礎演習', 101), 概要: '機械学習を扱います．' }]
  for (const [question, table] of [
    ['こんにちは．時間割を組んで', '追加候補'],
    ['こんばんは、基礎演習の概要を教えて', '基本情報'],
    ['はじめまして！機械学習を学べる授業はある？', '推薦科目'],
  ]) {
    assert.ok(ask(catalog, question).表.some(({ 表題 }) => 表題 === table))
  }
})

test('実DBの科目を全半角・大小文字・算用数字・ローマ数字・空白の違いを越えて照合する', () => {
  const catalog = readDatabase('intelligent')
  for (const variant of [
    'ＣプログラミングⅠ',
    'CプログラミングⅠ',
    'Cプログラミング1',
    'cプログラミングⅠ',
    'Ｃ プログラミング １',
    'CプログラミングI',
    'ｃ プログラミング ｉ',
  ]) {
    const answer = ask(catalog, `${variant}の概要は？`)
    assert.ok(answer.文.startsWith('ＣプログラミングⅠ\n'))
    assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, key(11610090)])
    assert.deepEqual(
      parseCourseList(catalog, `1年春学期\n${variant}`).見つかった科目の科目コードの一覧,
      [key(11610090)],
    )
    assert.deepEqual(
      getCourseListCandidates(catalog, variant).map(({ 科目コード }) => 科目コード),
      [11610090],
    )
  }
})

test('実DBの科目番号は小数や別の整数の途中では一致せず，句読点の直前では一致する', () => {
  const catalog = readDatabase('intelligent')
  for (const question of [
    'Cプログラミング1.5の概要は？',
    'Cプログラミング１．５の概要は？',
    'Cプログラミング10の概要は？',
  ]) {
    const answer = ask(catalog, question)
    assert.match(answer.文, /科目名を入力してください/u, question)
    assert.deepEqual(answer.表, [], question)
  }
  for (const [question, table] of [
    ['Cプログラミング1の概要は？', '基本情報'],
    ['Cプログラミング１の概要は？', '基本情報'],
    ['CプログラミングⅠの概要は？', '基本情報'],
    ['cプログラミングiの概要は？', '基本情報'],
    ['Cプログラミング1．概要を教えて', '基本情報'],
    ['Cプログラミング1、成績分布を教えて', '得点分布'],
  ]) {
    const answer = ask(catalog, question)
    assert.match(answer.文, /^ＣプログラミングⅠ\n/u, question)
    assert.equal(answer.表[0].表題, table, question)
  }
})

test('修得科目の一覧とクラス候補では小数を整数の科目番号として扱わない', () => {
  const catalog = readDatabase('intelligent')
  for (const name of ['Cプログラミング1.5', 'Cプログラミング１．５', 'Cプログラミング1 ． 5']) {
    const result = parseCourseList(catalog, `1年春学期\n${name}`)
    assert.deepEqual(result.見つかった科目の科目コードの一覧, [], name)
    assert.deepEqual(result.クラスを選ぶ必要がある科目名の一覧, [], name)
    assert.deepEqual(getCourseListCandidates(catalog, name), [], name)
  }
})

test('推薦では概要の小数を整数で検索した科目番号の一致に数えない', () => {
  const catalog = [
    course('ＣプログラミングⅠ', 101),
    { ...course('演習', 102), 概要: 'Cプログラミング１．５の資料を読む．' },
    { ...course('実習', 103), 概要: 'Cプログラミング１．概要と資料を読む．' },
  ]
  const recommend = (query) =>
    recommendCourse(catalog, {}, '学部', query, []).map(({ 科目コード }) => 科目コード)
  assert.deepEqual(recommend('Cプログラミング1'), [101, 103])
  assert.deepEqual(recommend('Cプログラミング1.5'), [102])
})

test('番号の表記ゆれを含むクラス指定・英語名・複数科目の一括入力を処理する', () => {
  const catalog = [...readDatabase('infoEngineering'), course('Data Science II', 901)]
  const name = '大学院特別講義 Ⅰ'
  const input = `1年春学期\n${name} ｸﾗｽ ２\nＤＡＴＡ science 2\n通信工学特論２`
  const parsed = parseCourseList(catalog, input)
  assert.deepEqual(parsed.見つかった科目の科目コードの一覧, [
    key(31600001, 2),
    key(901),
    key(31610007),
  ])
  assert.deepEqual(parsed.見つからなかった科目名の一覧, [])
  assert.deepEqual(
    getCourseListCandidates(catalog, name).map(({ クラス }) => クラス),
    [1, 2, 3],
  )
  assert.match(
    ask(catalog, `${name} ｸﾗｽ２の概要は？`, '大学院').文,
    /^大学院特別講義１（クラス2）/u,
  )
})

test('英単語の中のローマ数字風の綴りと番号を区別する', () => {
  const catalog = [
    course('Civil Engineering', 901),
    course('I am a Scientist', 902),
    course('JavaⅠ', 903),
  ]
  for (const [name, code] of [
    ['ＣＩＶＩＬ engineering', 901],
    ['i am a scientist', 902],
    ['java 1', 903],
  ]) {
    assert.equal(getCourseListCandidates(catalog, name)[0]?.科目コード, code)
  }
  assert.deepEqual(getCourseListCandidates(catalog, '1 am a Scientist'), [])
  assert.deepEqual(getCourseListCandidates(catalog, 'C1v1l Engineering'), [])
})

test('表記ゆれがあっても最長の一致を使い，I・II・IVと1・10を区別する', () => {
  const catalog = [
    course('演習', 900),
    course('演習Ⅰ', 901),
    course('演習Ⅱ', 902),
    course('演習Ⅳ（応用）', 904),
    course('演習１０', 910),
  ]
  for (const [variant, code] of [
    ['演習 1', 901],
    ['演習 ｉｉ', 902],
    ['演習 4', 904],
    ['演習 X', 910],
  ]) {
    ask(catalog, `${variant}の概要は？`)
    assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, key(code)])
  }
  assert.match(ask(catalog, '演習１１の概要は？').文, /科目名を入力してください/u)
})

test('異なる正式名が同じ比較結果になったら選択を保留する', () => {
  const catalog = [course('Ｃ言語Ⅰ', 101), course('c言語１', 102)]
  const answer = ask(catalog, 'C言語Iの概要は？')
  assert.match(answer.文, /Ｃ言語Ⅰ\nc言語１/u)
  assert.deepEqual(answer.表, [])
  assert.deepEqual(
    parseCourseList(catalog, '1年春学期\nC言語I').クラスを選ぶ必要がある科目名の一覧,
    ['C言語I'],
  )
  assert.deepEqual(getCourseListCandidates(catalog, 'C言語I'), catalog)
})

test('全DBの正式名には表記ゆれによる別科目名の衝突がない', () => {
  for (const department of ['intelligent', 'systemDesign', 'infoEngineering', 'doshisha']) {
    const catalog = readDatabase(department)
    if (department === 'intelligent' || department === 'systemDesign')
      catalog.push(...readDatabase('doshisha'))
    for (const name of new Set(catalog.map((course) => course.科目名))) {
      const names = getCourseListCandidates(catalog, name).map((course) => course.科目名)
      assert.deepEqual(new Set(names), new Set([name]), `${department} / ${name}`)
    }
  }
})

test('answerChatは授業概要の原文と基本情報・成績評価基準・教科書を返す', () => {
  const original = {
    ...course('画像処理', 101),
    概要: '1行目\n\n2行目',
    開講コマ: [
      ['火', [1, 2]],
      ['木', [3]],
    ],
    成績評価基準: [{ item: '演習', weight: null, note: null }],
    テキスト: ['教科書A', '教科書B'],
  }
  const catalog = [original]
  const actual = ask(catalog, '画像処理の概要を教えて')
  assert.ok(actual.文.includes(original.概要))
  assert.ok(actual.文.includes('教科書A\n教科書B'))
  assert.deepEqual(
    actual.表.map(({ 表題 }) => 表題),
    ['基本情報', '成績評価基準'],
  )
  assert.deepEqual(actual.表[0].行.slice(0, 2), [
    ['開講期間', '－'],
    ['開講コマ', '火1・2，木3'],
  ])
  assert.deepEqual(actual.表[1].行, [['演習', '－', '']])
  assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, key(101)])
})

test('answerChatは科目がある質問で得点分布を優先し，0％と欠損を区別する', () => {
  const scores = { 'A+': 50, B: 0, F: null }
  const catalog = [{ ...course('画像処理特論', 101), 登録者数: 30, 得点分布: scores }]
  const config = {}
  const plansBefore = planTimetableMock.mock.callCount()
  getLabelMock.mock.mockImplementationOnce(() => 'おすすめ')
  const actual = answerChat(
    catalog,
    config,
    '大学院',
    false,
    '画像処理特論の難易度と概要を知りたい．時間割を組んで',
    {},
    [],
    [],
  )
  assert.ok(actual.文.includes('登録者数 30人'))
  assert.doesNotMatch(actual.文, /ラベル/u)
  assert.equal(actual.表[0].ラベル, 'おすすめ')
  assert.deepEqual(
    actual.表.map(({ 表題 }) => 表題),
    ['得点分布', '成績評価基準'],
  )
  assert.deepEqual(actual.表[0].行[0], ['A+', '50%'])
  assert.deepEqual(actual.表[0].行[3], ['B', '0%'])
  assert.deepEqual(actual.表[0].行.at(-1), ['F', '－'])
  assert.deepEqual(getLabelMock.mock.calls.at(-1).arguments, [config, '大学院', 30, scores])
  assert.equal(planTimetableMock.mock.callCount(), plansBefore)
})

test('答えに分布非公開の案内と公開人数を含め，評価基準は表示する', () => {
  getLabelMock.mock.mockImplementationOnce(() => 'データ不足')
  const response = ask(readDatabase('infoEngineering'), '組込みシステム特論は難しい？', '大学院')
  assert.ok(response.文.includes('登録者数 8人'))
  assert.ok(response.文.includes('得点分布のデータがありません．'))
  assert.ok(response.文.includes('【ラベル】データ不足'))
  assert.deepEqual(
    response.表.map(({ 表題 }) => 表題),
    ['成績評価基準'],
  )
  assert.equal(response.表[0].行.length, 3)

  const catalog = [
    { ...course('実験演習', 101), 登録者数: 0, 得点分布: null },
    { ...course('基礎演習', 102), 登録者数: null, 得点分布: null },
  ]
  assert.match(ask(catalog, '実験演習の得点分布は？').文, /登録者数 0人/u)
  assert.doesNotMatch(ask(catalog, '基礎演習の得点分布は？').文, /登録者数/u)
})

test('質問の最長一致で，全角半角・空白・括弧省略を処理する', () => {
  const catalog = [
    { ...course('C言語', 101), 概要: '短い科目名' },
    { ...course('Ｃ言語プログラミング（応用）', 102), 概要: '長い科目名' },
  ]
  for (const question of [
    'Ｃ 言語プログラミングの概要は？',
    'C言語プログラミング(応用)の概要は？',
  ]) {
    const response = ask(catalog, question)
    assert.ok(response.文.includes('長い科目名'))
    assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, key(102)])
  }
})

test('同じ長さなら括弧を省いた候補より正式名を優先する', () => {
  const catalog = [
    { ...course('画像処理（応用）', 101), 概要: '応用の概要' },
    { ...course('画像処理', 102), 概要: '正式名の概要' },
  ]
  assert.ok(ask(catalog, '画像処理はどんな授業？').文.includes('正式名の概要'))
})

test('同名の複数クラスを聞き返し，明記されたクラスだけを採用する', () => {
  const catalog = readDatabase('infoEngineering')
  const before = getCourseContentMock.mock.callCount()
  for (const question of [
    '大学院特別講義１の概要は？',
    '大学院特別講義１ クラス99の概要は？',
    '大学院特別講義１ クラス1とクラス2の概要は？',
  ]) {
    const response = ask(catalog, question, '大学院')
    assert.ok(response.文.includes('科目名とクラスを指定'))
    assert.ok(response.文.includes('大学院特別講義１（クラス2）'))
    assert.deepEqual(response.表, [])
  }
  assert.equal(getCourseContentMock.mock.callCount(), before)
  const response = ask(catalog, '大学院特別講義１ クラス番号：２の概要は？', '大学院')
  assert.ok(response.文.includes('大学院特別講義１（クラス2）'))
  assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, key(31600001, 2)])
})

test('同じ長さの異なる科目名が同時に出たときは科目を聞き返す', () => {
  const catalog = [course('画像処理', 101), course('信号処理', 102)]
  const result = ask(catalog, '画像処理と信号処理の概要は？')
  assert.match(result.文, /科目名とクラスを指定/)
  assert.match(result.文, /画像処理\n信号処理/)
  assert.deepEqual(result.表, [])
})

const noFormat = { 深さ: 0, 強調: false, ラベル: null }

test('単一の検索語を自然文から抽出し，情報工学専攻の実DBで推薦する', () => {
  const catalog = readDatabase('infoEngineering')
  assert.deepEqual(ask(catalog, '対話システムを学べる授業は？', '大学院').表, [
    { 表題: '推薦科目', 列: ['科目名'], 行: [['知識情報処理特論']], 行の書式: [noFormat] },
  ])
})

test('自然文の語の区切りを保持し，複数検索語の推薦を呼ぶ', () => {
  const catalog = [
    { ...course('応用演習', 101), 概要: '機械学習を扱う' },
    { ...course('横断演習', 102, 2), 概要: '画像処理と機械学習を扱う' },
  ]
  for (const question of [
    '画像処理や機械学習について学べる授業は？',
    '画像処理　機械学習 を 学べる授業は？',
  ]) {
    getLabelMock.mock.mockImplementationOnce(() => 'おすすめ')
    const [table] = ask(catalog, question).表
    assert.deepEqual(table.行, [['横断演習（クラス2）'], ['応用演習']])
    assert.deepEqual(table.行の書式, [{ ...noFormat, ラベル: 'おすすめ' }, noFormat])
  }
})

test('科目名の完全一致を推薦のキーワードより優先する', () => {
  const catalog = [{ ...course('機械学習', 101), 概要: '授業の概要' }]
  const result = ask(catalog, '機械学習について学べる授業はある？')
  assert.ok(result.文.includes('授業の概要'))
  assert.equal(result.表[0].表題, '基本情報')
})

test('推薦に履修状況を渡し，修得済みの科目を除外する', () => {
  const catalog = [
    { ...course('基礎演習', 101), 概要: '機械学習を扱う' },
    { ...course('応用演習', 102), 概要: '機械学習を扱う' },
  ]
  const config = {}
  const records = Object.freeze([{ ...key(101), 修得状況: '修得' }])
  getEarnedCoursesMock.mock.mockImplementationOnce(() => ({
    修得済み科目コードの一覧: [key(101)],
    修得済みのデータベースにない科目の一覧: [],
  }))
  const result = answerChat(
    catalog,
    config,
    '学部',
    true,
    '機械学習の 授業 は ある？',
    {},
    records,
    [],
  )
  assert.deepEqual(result.表[0].行, [['応用演習']])
  assert.deepEqual(getEarnedCoursesMock.mock.calls.at(-1).arguments, [records, []])
  assert.deepEqual(getLabelMock.mock.calls.at(-1).arguments, [config, '学部', null, null])
})

test('時間割作成を時間割確認より優先し，plannerの入力と出力を渡す', () => {
  const catalog = [{ ...course('実験演習', 101, 2), 開講期間: '春', 開講コマ: [['火', [2, 3]]] }]
  const config = {}
  const records = Object.freeze([{ ...key(102), 学期: '秋', 修得状況: '履修中' }])
  const manual = Object.freeze([{ 科目名: '手入力科目', 修得状況: '修得' }])
  const checksBefore = checkTimetableMock.mock.callCount()
  planTimetableMock.mock.mockImplementationOnce(() => ({
    不足単位表: [{ 区分: '合計', min_credits: 128, 修得単位数: 90, 不足単位数: 38 }],
    追加候補の一覧: [{ ...key(101, 2), 理由: '選択・A・Ⅰ・1dの不足を補う' }],
  }))
  getLabelMock.mock.mockImplementationOnce(() => 'おすすめ')
  for (const 不足単位数 of [38, 36]) {
    getShortageMock.mock.mockImplementationOnce(
      () => ({ '卒業・修了までの不足単位数': 不足単位数 }),
      getShortageMock.mock.callCount() + (不足単位数 === 38 ? 0 : 1),
    )
  }
  const result = answerChat(
    catalog,
    config,
    '学部',
    true,
    '不足もあるので今年の時間割案を作って',
    { 現在の学年: 3, 現在の時期: '4月' },
    records,
    manual,
  )
  assert.equal(
    result.文,
    '今年度の時間割案です．\nこの案の科目をすべて修得すると，卒業までの不足単位数は38単位から36単位になります．',
  )
  assert.deepEqual(
    getShortageMock.mock.calls.slice(-2).map(({ arguments: args }) => args),
    [
      [catalog, config, records, manual],
      [catalog, config, [...records, { ...key(101, 2), 学期: '春', 修得状況: '履修中' }], manual],
    ],
  )
  assert.deepEqual(result.時間割案, {
    追加する科目の一覧: [{ ...key(101, 2), 学期: '春' }],
    外す科目の一覧: [],
  })
  assert.deepEqual(
    result.表.map(({ 表題 }) => 表題),
    ['追加候補'],
  )
  assert.deepEqual(result.表[0].列, ['科目名', '開講期間', '開講コマ', '理由'])
  assert.deepEqual(result.表[0].行, [
    ['実験演習（クラス2）', '春', '火2・3', '選択・A・Ⅰ・1dの不足を補う'],
  ])
  assert.deepEqual(result.表[0].行の書式, [{ ...noFormat, ラベル: 'おすすめ' }])
  assert.deepEqual(planTimetableMock.mock.calls.at(-1).arguments, [
    catalog,
    config,
    '学部',
    true,
    records,
    manual,
    3,
    '4月',
    null,
    null,
  ])
  assert.equal(checkTimetableMock.mock.callCount(), checksBefore)

  const noCandidates = ask([], '今年の時間割を組んで')
  assert.doesNotMatch(noCandidates.文, /単位になります/u)
  assert.deepEqual(noCandidates.時間割案, { 追加する科目の一覧: [], 外す科目の一覧: [] })
  assert.deepEqual(
    noCandidates.表.map(({ 行 }) => 行),
    [[]],
  )
})

test('月曜から土曜までを認識し，学期の指定がなければ曜日だけをplanTimetableに渡す', () => {
  const checkBefore = checkTimetableMock.mock.callCount()
  for (const [question, day] of [
    ['月曜日を空けて', '月'],
    ['火曜を空けてください', '火'],
    ['水曜を休みにしたい', '水'],
    ['こんにちは．木曜日 を 空けて', '木'],
    ['木曜日を空けてほしい', '木'],
    ['金曜日を空けて．あと何単位？', '金'],
    ['土曜を空けて，時間割を組んで', '土'],
  ]) {
    const response = ask([], question)
    const args = planTimetableMock.mock.calls.at(-1).arguments
    assert.deepEqual(args.slice(8), [day, null], question)
    assert.equal(response.文.split('\n')[0], `春学期と秋学期の${day}曜日を空ける案です．`, question)
    assert.doesNotMatch(response.文, /外せ|残ることがあります/u, question)
    assert.match(response.文, /追加・除外する科目はありません/u, question)
    assert.deepEqual(
      response.表.map(({ 表題 }) => 表題),
      ['外す科目', '追加候補'],
    )
    assert.equal(response.時間割案, null)
  }
  assert.equal(checkTimetableMock.mock.callCount(), checkBefore)
})

test('曜日を空ける学期を読み取ってplannerに渡し，対象の学期を回答の最初に示す', () => {
  const askIn = (month, question) =>
    answerChat([], {}, '学部', true, question, { 現在の学年: 3, 現在の時期: month }, [], [])
  for (const [month, question, term, target] of [
    ['4月', '春学期の金曜を空けて', '春', '春学期'],
    ['4月', '春の金曜を空けて', '春', '春学期'],
    ['4月', '秋の金曜日を休みにしたい', '秋', '秋学期'],
    ['4月', '秋学期は金曜を空けて', '秋', '秋学期'],
    ['4月', '金曜を空けて．秋学期だけでいい', '秋', '秋学期'],
    ['4月', '春学期はそのままで，秋学期の金曜を空けて', '秋', '秋学期'],
    ['4月', '春の月曜は空けないで，秋の金曜を空けて', '秋', '秋学期'],
    ['4月', '春学期と秋学期の金曜を空けて', null, '春学期と秋学期'],
    ['4月', '春休み前の金曜を空けて', null, '春学期と秋学期'],
    ['4月', '金曜を空けて', null, '春学期と秋学期'],
    ['9月', '金曜を空けて', null, '秋学期'],
    ['9月', '秋の金曜を空けて', '秋', '秋学期'],
  ]) {
    const response = askIn(month, question)
    const args = planTimetableMock.mock.calls.at(-1).arguments
    assert.deepEqual(args.slice(7), [month, '金', term], question)
    assert.equal(response.文.split('\n')[0], `${target}の金曜日を空ける案です．`, question)
  }

  const plansBefore = planTimetableMock.mock.callCount()
  assert.deepEqual(askIn('9月', '春学期の金曜を空けて'), {
    文: '9月のため，春学期の時間割は変更できません．',
    表: [],
    時間割案: null,
  })
  assert.equal(planTimetableMock.mock.callCount(), plansBefore)
})

test('曜日を空けた時間割を組む表現でも指定曜日をplannerに渡す', () => {
  for (const question of ['金曜日を空けた時間割を組んで', '金曜を空けるように組んで']) {
    const response = ask([], question)
    assert.match(response.文, /の金曜日を空ける案です．/u, question)
    assert.equal(planTimetableMock.mock.calls.at(-1).arguments[8], '金', question)
  }
})

test('複数曜日や日曜の依頼では，通常の時間割作成にも振り分けない', () => {
  const planBefore = planTimetableMock.mock.callCount()
  for (const question of [
    '月曜と水曜日を空けて',
    '火・木曜は休みにしたい',
    '日曜日を空けて，時間割を組んで',
    '土日を空けて',
    '月曜から水曜まで空けて',
    '月曜を空けて，金曜も空けて',
    '月曜を空けて，金曜もお願いします',
    '木曜日を空けて，金曜もお願い',
    '木曜日を空けて、金曜日もお願い！',
    '月曜か水曜を空けて',
    '木曜または金曜のどちらかを空けて',
    '金曜と土曜を空けた時間割を組んで',
    '日曜日を空けるように組んで',
  ]) {
    const response = ask([], question)
    assert.match(response.文, /月曜日から土曜日の中で1つだけ/u, question)
    assert.equal(response.時間割案, null)
  }
  assert.equal(planTimetableMock.mock.callCount(), planBefore)
})

test('曜日を空けることを否定した場合は時間割案の作成を依頼しない', () => {
  const planBefore = planTimetableMock.mock.callCount()
  for (const question of [
    '木曜日を空けてほしくない',
    'こんにちは．木曜を空けて欲しくはないです．',
    '木曜を空けてもらいたくありません',
    '木曜日は空けないでください',
    '木曜を休みにしたいわけではない',
    '金曜を空けたくない',
    '金曜を空けたくはありません',
    '金曜を空ける必要がない',
    '金曜を空けるな',
  ]) {
    const response = ask([], question)
    assert.equal(response.時間割案, null, question)
  }
  assert.equal(planTimetableMock.mock.callCount(), planBefore)
})

test('月や日付の指定を曜日の指定として扱わない', () => {
  const planBefore = planTimetableMock.mock.callCount()
  for (const question of ['今日を空けて', '4月を空けて', '１２日を空けるように組んで']) {
    const response = ask([], question)
    assert.doesNotMatch(response.文, /曜日を空ける案|月曜日から土曜日の中で1つ/u)
    assert.equal(response.時間割案, null, question)
  }
  assert.equal(planTimetableMock.mock.callCount(), planBefore)
})

test('否定された曜日を除き，肯定された曜日だけをplannerに渡す', () => {
  const response = ask([], '木曜日を空けてほしくない．金曜日を空けて')
  assert.match(response.文, /の金曜日を空ける案です．/u)
  assert.equal(planTimetableMock.mock.calls.at(-1).arguments[8], '金')
})

test('曜日指定の回答はDB科目と手入力科目を外す案を表示し，履修状況を変更しない', () => {
  const catalog = [
    { ...course('春の講義', 101), 開講期間: '春' },
    { ...course('秋の演習', 102, 2), 開講期間: '秋' },
    course('学期つき演習', 103, 1),
  ]
  const records = Object.freeze([
    Object.freeze({ ...key(101), 学年: 2, 学期: '春', 修得状況: '履修中' }),
  ])
  const manual = Object.freeze([
    Object.freeze({ ...key(null), 科目名: '手入力演習', 学年: 2, 学期: '秋', 修得状況: '履修中' }),
  ])
  const removals = Object.freeze([
    Object.freeze({ ...key(101), 学期: '春' }),
    Object.freeze({ ...key(null), 科目名: '手入力演習', 学期: '秋' }),
  ])
  const additions = [
    { ...key(102, 2), 理由: '空きコマに入る' },
    { ...key(103, 1), 学期: '春', 理由: '登録必須' },
  ]
  planTimetableMock.mock.mockImplementationOnce(() => ({
    ...emptyTimetablePlan,
    不足単位表: [{ 区分: '合計', min_credits: 128, 修得単位数: 90, 不足単位数: 38 }],
    追加候補の一覧: additions,
    外す科目の一覧: removals,
    外せない科目名の一覧: ['線形代数学Ⅰ', '手入力の必修'],
  }))
  const saved = JSON.stringify({ records, manual })
  const response = answerChat(
    catalog,
    {},
    '学部',
    true,
    '木曜を空けて',
    { 現在の学年: 2, 現在の時期: '4月' },
    records,
    manual,
  )
  assert.equal(
    response.文.split('\n')[1],
    '次の科目は必修または登録必須の区分のため外せません：線形代数学Ⅰ，手入力の必修',
  )
  assert.deepEqual(
    response.表.map(({ 表題 }) => 表題),
    ['外す科目', '追加候補'],
  )
  assert.deepEqual(response.表[0].行, [
    ['春の講義', '春'],
    ['手入力演習', '秋'],
  ])
  assert.deepEqual(response.表[1].行, [
    ['秋の演習（クラス2）', '秋', '－', '空きコマに入る'],
    ['学期つき演習（クラス1）', '春', '－', '登録必須'],
  ])
  assert.equal(response.時間割案, null)
  assert.equal(JSON.stringify({ records, manual }), saved)
})

test('時間割の作成では，学期が不明な追加候補を登録対象から除く', () => {
  const catalog = [course('学期不明の科目', 102)]
  planTimetableMock.mock.mockImplementationOnce(() => ({
    ...emptyTimetablePlan,
    追加候補の一覧: [key(102)],
  }))
  const response = ask(catalog, '今年の時間割を組んで')
  assert.deepEqual(response.時間割案, { 追加する科目の一覧: [], 外す科目の一覧: [] })
  assert.match(response.文, /学期を確認できない追加候補/u)
})

test('曜日指定に未対応のplannerから通常の時間割案を登録用として返さない', () => {
  planTimetableMock.mock.mockImplementationOnce(() => ({
    不足単位表: [],
    追加候補の一覧: [key(101)],
  }))
  const response = ask([{ ...course('木曜の科目', 101), 開講期間: '秋' }], '木曜を空けて')
  assert.match(response.文, /曜日を指定した時間割案を作成できません/u)
  assert.equal(response.時間割案, null)
})

test('外せない科目名の一覧が取得できない場合は，指定曜日に科目が残り得ることを伝える', () => {
  planTimetableMock.mock.mockImplementationOnce(() => ({
    不足単位表: [],
    追加候補の一覧: [],
    外す科目の一覧: [],
  }))
  const response = ask([], '木曜日を空けて')
  assert.match(response.文, /指定した曜日に残ることがあります/u)
})

test('4月・9月の時期をplannerに渡し，時間割の作成の案にはplannerが返す学期を保持する', () => {
  const spring = { ...key(101), 学期: '春' }
  const fall = { ...key(102, 3), 学期: '秋' }
  for (const [month, additions] of [
    ['4月', [spring, fall]],
    ['9月', [fall]],
  ]) {
    planTimetableMock.mock.mockImplementationOnce(() => ({
      ...emptyTimetablePlan,
      追加候補の一覧: additions,
    }))
    const response = answerChat(
      [],
      {},
      '学部',
      true,
      '今年の時間割を組んで',
      {
        現在の学年: 2,
        現在の時期: month,
      },
      [],
      [],
    )
    assert.deepEqual(planTimetableMock.mock.calls.at(-1).arguments.slice(6), [2, month, null, null])
    assert.deepEqual(response.時間割案, {
      追加する科目の一覧: additions,
      外す科目の一覧: [],
    })
  }
})

test('時間割確認を推薦より優先し，見込みと代替案を整形する', () => {
  const catalog = [
    course('基礎演習', 101),
    { ...course('応用演習', 102, 2), 開講期間: '秋', 開講コマ: [['集中', null]] },
  ]
  const config = {}
  const records = Object.freeze([])
  const manual = Object.freeze([])
  const recsBefore = getEarnedCoursesMock.mock.callCount()
  checkTimetableMock.mock.mockImplementationOnce(() => ({
    不足単位表: [
      { 区分: '必修', min_credits: 8, 修得単位数: 6, 不足単位数: 2 },
      { 区分: '選択', min_credits: null, 修得単位数: 20, 不足単位数: 0 },
      { 区分: '合計', min_credits: 30, 修得単位数: 26, 不足単位数: 4 },
    ],
    追加候補の一覧: [{ ...key(102, 2), 理由: '必修の不足を補う' }],
    代替案: [
      {
        高難易度の科目: key(101),
        代替候補の一覧: [{ ...key(102, 2), 理由: '同じ区分（必修）で，空きコマに入る' }],
      },
    ],
  }))
  const result = answerChat(
    catalog,
    config,
    '大学院',
    false,
    'この時間割で大丈夫？ 機械学習を学べる授業はある？',
    { 現在の学年: 2, 現在の時期: '9月' },
    records,
    manual,
  )
  assert.equal(
    result.文,
    'この時間割をすべて修得すると，修了まであと4単位です（必修 あと2単位）．' +
      '空きコマに入る追加候補が1件，高難易度の科目が1件（基礎演習）あります．',
  )
  assert.deepEqual(
    result.表.map(({ 表題 }) => 表題),
    ['不足単位表', '追加候補', '代替案'],
  )
  assert.deepEqual(result.表[0], {
    表題: '不足単位表',
    区分表: [
      { 区分: '必修', 必要単位数: 8, 修得単位数: 6, 不足単位数: 2 },
      { 区分: '選択', 必要単位数: null, 修得単位数: 20, 不足単位数: 0 },
      { 区分: '合計', 必要単位数: 30, 修得単位数: 26, 不足単位数: 4 },
    ],
  })
  assert.deepEqual(result.表[1].行, [['応用演習（クラス2）', '秋', '集中', '必修の不足を補う']])
  assert.deepEqual(result.表[2].列, ['元の科目', '代替候補', '理由'])
  assert.deepEqual(result.表[2].行, [
    ['基礎演習', '応用演習（クラス2）', '同じ区分（必修）で，空きコマに入る'],
  ])
  assert.equal(result.時間割案, null)
  assert.deepEqual(checkTimetableMock.mock.calls.at(-1).arguments, [
    catalog,
    config,
    '大学院',
    false,
    records,
    manual,
    2,
    '9月',
  ])
  assert.equal(getEarnedCoursesMock.mock.callCount(), recsBefore)
})

test('時間割の確認の総評は，不足が残る一番下の区分を3つまで示す', () => {
  const row = (区分, 不足単位数) => ({ 区分, min_credits: null, 修得単位数: 0, 不足単位数 })
  const summary = (rows, program = '学部') => {
    checkTimetableMock.mock.mockImplementationOnce(() => ({
      不足単位表: rows,
      追加候補の一覧: [],
      代替案: [],
    }))
    return ask([], 'この時間割で大丈夫？', program).文.split('\n')[0]
  }
  const counts = '空きコマに入る追加候補が0件あり，高難易度の科目はありません．'

  assert.equal(
    summary([
      row('必修', 0),
      row('選択', 40),
      row('選択・A', 30),
      row('選択・A・Ⅰ', 20),
      row('選択・A・Ⅰ・1a', 0),
      row('選択・A・Ⅰ・1d', 6),
      row('選択・A・Ⅱ', 0),
      row('選択・B', 10),
      row('選択・B・Ⅰ', 4),
      row('選択・B・Ⅱ', 2),
      row('選択・B・Ⅲ', 4),
      row('合計', 40),
    ]),
    `この時間割をすべて修得すると，卒業まであと40単位です（選択・A・Ⅰ・1d あと6単位，選択・B・Ⅰ あと4単位，選択・B・Ⅱ あと2単位）．${counts}`,
  )
  assert.equal(
    summary([row('必修', 0), row('選択', 0), row('合計', 4)], '大学院'),
    `この時間割をすべて修得すると，修了まであと4単位です．${counts}`,
  )
  assert.equal(
    summary([row('合計', 0)]),
    `この時間割をすべて修得すれば，卒業要件を満たします．${counts}`,
  )
  assert.equal(
    summary([row('合計', 0)], '大学院'),
    `この時間割をすべて修得すれば，修了要件を満たします．${counts}`,
  )
})

test('実際の不足単位計算が返す区分と順序を，不足単位表の区分表に保つ', () => {
  const catalog = readDatabase('intelligent')
  const config = load(readFileSync(new URL('../config/intelligent.yaml', import.meta.url), 'utf8'))
  const records = [{ ...key(11610090), 修得状況: '修得' }]
  const { 不足単位表 } = getShortage(catalog, config, records, [])
  getShortageMock.mock.mockImplementationOnce(getShortage)

  const { 表 } = answerChat(catalog, config, '学部', true, '卒業まであと何単位？', {}, records, [])
  assert.deepEqual(
    表.map(({ 表題 }) => 表題),
    ['不足単位表'],
  )
  const [table] = 表
  assert.deepEqual(
    table.区分表,
    不足単位表.map(({ min_credits, ...row }) => ({ ...row, 必要単位数: min_credits })),
  )
  assert.deepEqual(
    table.区分表.slice(0, 5).map(({ 区分 }) => 区分),
    ['必修', '選択', '選択・A', '選択・A・Ⅰ', '選択・A・Ⅰ・1a'],
  )
  assert.equal(table.区分表.at(-1).区分, '合計')
})

test('科目名がない質問・DBに存在しない科目名を聞き返す', () => {
  const catalog = [course('宗教学（１）', 101), course('宗教学（２）', 102)]
  const before = getCourseContentMock.mock.callCount()
  for (const question of [
    '得点分布を見せて',
    '未登録サンプル特論の概要は？',
    '宗教学（３）の成績は？',
  ]) {
    const answer = ask(catalog, question)
    assert.match(answer.文, /科目名を入力/)
    assert.deepEqual(answer.表, [])
  }
  assert.equal(getCourseContentMock.mock.callCount(), before)
})

test('科目名は検出できても依存先から科目を取得できなければ案内を返す', () => {
  const catalog = [course('演習', 101)]
  getCourseContentMock.mock.mockImplementationOnce(() => null)
  assert.deepEqual(ask(catalog, '演習の得点分布は？'), {
    文: '演習のデータが見つかりませんでした．',
    表: [],
    時間割案: null,
  })
})

test('推薦候補がない質問と学びたい内容が空の質問に案内を返す', () => {
  assert.match(ask([], '未登録の話題を学べる授業は？').文, /科目が見つかりません/)
  assert.match(ask([], '学べる授業はある？').文, /学びたい内容やキーワードを入力/)
})

test('空入力・判定対象外の質問に課程別の質問例を返す', () => {
  assert.match(ask([], '　\n').文, /卒業まであと何単位/)
  assert.match(ask([], 'こんにちは', '大学院').文, /修了まであと何単位/)
})

test('実DBの学部2学科で科目名を判定し，学部の評価区分を返す', () => {
  for (const [department, name, code, count, aRate] of [
    ['intelligent', 'CプログラミングI', 11610090, 79, '50.6%'],
    ['systemDesign', 'プログラミングC言語I', 11615021, 80, '41.3%'],
  ]) {
    const catalog = readDatabase(department)
    const result = ask(catalog, `${name}の得点分布は？`)
    assert.match(result.文, new RegExp(`登録者数 ${count}人`))
    assert.ok(!result.文.includes('【ラベル】'))
    assert.equal(result.表[0].ラベル, null)
    assert.deepEqual(
      result.表[0].行.map(([grade]) => grade),
      ['A', 'B', 'C', 'D', 'F'],
    )
    assert.deepEqual(result.表[0].行[0], ['A', aRate])
    assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, key(code)])
  }
})

test('実DBで存在しないローマ数字の科目名を短い科目名として扱わない', () => {
  const catalog = readDatabase('intelligent')
  const before = getCourseContentMock.mock.callCount()
  for (const question of [
    'CプログラミングⅣの得点分布は？',
    'Ｃプログラミング ＩＸの成績は？',
    'CプログラミングIII2の概要は？',
  ]) {
    assert.match(ask(catalog, question).文, /科目名を入力してください/u)
  }
  assert.equal(getCourseContentMock.mock.callCount(), before)

  assert.equal(ask(catalog, 'Ｃ プログラミングⅡの概要は？').表[0].表題, '基本情報')
  assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, key(11610091)])
})

test('科目名の前後に続く英数字を照合し，括弧省略でも同じ境界を使う', () => {
  const catalog = [course('AI機械学習2（演習）', 101), course('量子情報', 102)]
  const before = getCourseContentMock.mock.callCount()
  for (const question of [
    'XAI機械学習2の概要は？',
    'AI機械学習20の概要は？',
    '量子情報3の概要は？',
    '量子情報Ⅳの概要は？',
  ]) {
    assert.match(ask(catalog, question).文, /科目名を入力してください/u)
  }
  assert.equal(getCourseContentMock.mock.callCount(), before)

  const response = ask(catalog, 'XAI機械学習2ではなく，ＡＩ機械学習２の概要は？')
  assert.equal(response.表[0].表題, '基本情報')
  assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, key(101)])
})

test('学業の単位と無関係な不足や大丈夫では時間割確認も不足単位の計算も呼ばない', () => {
  const before = checkTimetableMock.mock.callCount()
  const shortageBefore = getShortageMock.mock.callCount()
  for (const question of [
    'データ不足とは？',
    '知識が足りません',
    '資料は足りる？',
    '大丈夫ですか？',
    'メールを確認して',
  ]) {
    assert.match(ask([], question).文, /のように質問してください/u)
  }
  assert.equal(checkTimetableMock.mock.callCount(), before)
  assert.equal(getShortageMock.mock.callCount(), shortageBefore)
})

test('単独の「足りる？」は学部・大学院で不足単位表だけを返す', () => {
  const before = getShortageMock.mock.callCount()
  for (const program of ['学部', '大学院']) {
    for (const question of ['足りる？', 'こんにちは．足りる？']) {
      const answer = ask([], question, program)
      assert.deepEqual(
        answer.表.map(({ 表題 }) => 表題),
        ['不足単位表'],
      )
    }
  }
  assert.equal(getShortageMock.mock.callCount(), before + 4)
})

test('単独の「確認して」と時間割を指定した確認はcheckTimetableに渡す', () => {
  const before = checkTimetableMock.mock.callCount()
  for (const question of ['確認して', 'こんばんは．確認して。', 'この時間割で大丈夫？']) {
    const answer = ask([], question)
    assert.deepEqual(
      answer.表.map(({ 表題 }) => 表題),
      ['不足単位表', '追加候補'],
    )
  }
  assert.equal(checkTimetableMock.mock.callCount(), before + 3)
})

test('時間割の確認・作成と不足単位の質問を，言い換えでも判定する', () => {
  const counts = () =>
    [checkTimetableMock, planTimetableMock, getShortageMock].map((fn) => fn.mock.callCount())
  for (const [expected, questions] of [
    [
      [1, 0, 0],
      [
        'この時間割で問題ない？',
        'この時間割で問題ないですか？',
        'この時間割でいける？',
        'この時間割でいい？',
        'これでいい？',
        'これでいいですか？',
        'これで問題ない？',
        'この時間割で足りてる？',
      ],
    ],
    [
      [0, 1, 0],
      ['時間割を考えて', '今年の時間割を考えてください', '時間割を考えていただけますか？'],
    ],
    [
      [0, 0, 1],
      ['単位足りてる？', 'この時間割で単位足りてる？'],
    ],
    [
      [0, 0, 0],
      ['時間割を考えています', 'これでいい授業はある？', '問題ないです', 'いい天気ですね'],
    ],
  ]) {
    for (const question of questions) {
      const before = counts()
      ask([], question)
      assert.deepEqual(
        counts().map((count, index) => count - before[index]),
        expected,
        question,
      )
    }
  }
})

test('時間割作成，不足単位，時間割確認の判定を仕様書の順に行う', () => {
  const shortageBefore = getShortageMock.mock.callCount()
  const checkBefore = checkTimetableMock.mock.callCount()
  const planBefore = planTimetableMock.mock.callCount()
  const mixed = 'この時間割で大丈夫？ 卒業まであと何単位必要？'
  assert.deepEqual(
    ask([], mixed).表.map(({ 表題 }) => 表題),
    ['不足単位表'],
  )
  assert.match(ask([], `${mixed} 時間割を組んで`).文, /時間割案/u)
  assert.equal(getShortageMock.mock.callCount(), shortageBefore + 1)
  assert.equal(planTimetableMock.mock.callCount(), planBefore + 1)
  assert.equal(checkTimetableMock.mock.callCount(), checkBefore)
})

test('「大丈夫？」を含む実在科目の成績の質問は時間割確認に振り分けない', () => {
  const catalog = readDatabase('infoEngineering')
  const times = checkTimetableMock.mock.callCount()
  const answer = ask(catalog, '知識情報処理特論の成績は大丈夫？', '大学院')
  assert.match(answer.文, /^知識情報処理特論\n/u)
  assert.equal(answer.表[0].表題, '得点分布')
  assert.equal(checkTimetableMock.mock.callCount(), times)
})

test('知識が足りないという前置きを除いて学習内容を推薦する', () => {
  const catalog = [{ ...course('応用演習', 101), 概要: '機械学習とデータ分析を扱う' }]
  const before = checkTimetableMock.mock.callCount()
  for (const question of [
    '知識が足りないけど機械学習を学べる授業はある？',
    '数学が苦手だけれども、機械学習 データ分析を学べる授業は？',
  ]) {
    assert.deepEqual(ask(catalog, question).表[0].行, [['応用演習']])
  }
  assert.equal(checkTimetableMock.mock.callCount(), before)
})

test('学部と大学院の不足単位の質問はgetShortageだけを呼び，不足単位表だけを返す', () => {
  const catalog = [course('基礎演習', 101)]
  const config = {}
  const records = [{ ...key(101), 修得状況: '履修中' }]
  const manual = [{ 科目名: '手入力科目', 修得状況: '修得' }]
  const shortageBefore = getShortageMock.mock.callCount()
  const planBefore = planTimetableMock.mock.callCount()
  const checkBefore = checkTimetableMock.mock.callCount()
  const questions = [
    ['学部', '卒業まであと何単位？'],
    ['学部', '卒業まであと何単位必要？'],
    ['大学院', '修了まであと何単位？'],
    ['大学院', 'あと何単位？'],
    ['学部', '単位は足りる？'],
    ['学部', '卒業できる？'],
    ['大学院', '修了できる？'],
    ['学部', '卒業まで単位が足りない？'],
    ['大学院', '修了要件に足りない？'],
    ['学部', '不足している単位はある？'],
  ]
  for (const [program, question] of questions) {
    getShortageMock.mock.mockImplementationOnce(() => ({
      不足単位表: [{ 区分: '合計', min_credits: 30, 修得単位数: 26, 不足単位数: 4 }],
    }))
    const response = answerChat(
      catalog,
      config,
      program,
      program === '学部',
      question,
      {},
      records,
      manual,
    )
    assert.deepEqual(getShortageMock.mock.calls.at(-1).arguments, [
      catalog,
      config,
      records,
      manual,
    ])
    assert.deepEqual(Object.keys(response), ['文', '表', '時間割案'])
    assert.equal(response.時間割案, null)
    assert.deepEqual(
      response.表.map(({ 表題 }) => 表題),
      ['不足単位表'],
    )
    assert.deepEqual(response.表[0].区分表, [
      { 区分: '合計', 必要単位数: 30, 修得単位数: 26, 不足単位数: 4 },
    ])
  }
  assert.equal(getShortageMock.mock.callCount(), shortageBefore + questions.length)
  assert.equal(planTimetableMock.mock.callCount(), planBefore)
  assert.equal(checkTimetableMock.mock.callCount(), checkBefore)
})

test('時間割の確認で高難易度の科目名を示し，代替候補がない科目は文で伝える', () => {
  const catalog = [course('基礎演習', 101), course('発展演習', 102), course('代わりの演習', 103)]
  const candidate = { ...key(103), 理由: '同じ区分（必修）で，空きコマに入る' }
  const difficult = (code, 代替候補の一覧 = []) => ({ 高難易度の科目: key(code), 代替候補の一覧 })
  const checkBefore = checkTimetableMock.mock.callCount()
  const shortageBefore = getShortageMock.mock.callCount()
  for (const [question, alternatives, names, missing, titles] of [
    ['この時間割で大丈夫？', [], null, null, []],
    ['時間割を確認して', [difficult(101)], '1件（基礎演習）', '基礎演習', []],
    [
      '時間割を確認して',
      [difficult(101), difficult(102)],
      '2件（基礎演習，発展演習）',
      '基礎演習，発展演習',
      [],
    ],
    [
      '時間割を確認して',
      [difficult(101, [candidate]), difficult(102)],
      '2件（基礎演習，発展演習）',
      '発展演習',
      ['代替案'],
    ],
    ['時間割を確認して', [difficult(101, [candidate])], '1件（基礎演習）', null, ['代替案']],
  ]) {
    checkTimetableMock.mock.mockImplementationOnce(() => ({
      不足単位表: [noShortage],
      追加候補の一覧: [],
      代替案: alternatives,
    }))
    const response = ask(catalog, question)
    const [summary] = response.文.split('\n')
    if (names) assert.ok(summary.endsWith(`，高難易度の科目が${names}あります．`), summary)
    else assert.ok(summary.endsWith('あり，高難易度の科目はありません．'), summary)
    if (missing) {
      assert.equal(response.文.split('\n').at(-1), `${missing}の代わりになる科目はありません．`)
    } else {
      assert.doesNotMatch(response.文, /代わりになる科目|代替候補となる/u)
    }
    assert.deepEqual(
      response.表.map(({ 表題 }) => 表題),
      ['不足単位表', '追加候補', ...titles],
    )
  }
  assert.equal(checkTimetableMock.mock.callCount(), checkBefore + 5)
  assert.equal(getShortageMock.mock.callCount(), shortageBefore)
})

test('表示項目についての質問は，科目名が不明なら聞き返す', () => {
  const before = getEarnedCoursesMock.mock.callCount()
  for (const question of [
    '架空特論の概要について教えて',
    '架空演習の得点分布 について教えて',
    '架空演習について概要を教えて',
    '成績評価基準についてお願いします',
    '成績の評価基準について教えて',
    '難易度について知りたい',
    '難しさについて知りたい',
  ]) {
    const response = ask(database, question)
    assert.match(response.文, /科目名を入力してください/u)
    assert.deepEqual(response.表, [])
  }
  assert.equal(getEarnedCoursesMock.mock.callCount(), before)
})

test('についてでも学びたい内容を尋ねる場合には推薦を返す', () => {
  const catalog = [{ ...course('応用演習', 101), 概要: '機械学習，成績分析，得点分布の可視化' }]
  for (const question of [
    '機械学習について教えて',
    '成績分析について教えて',
    '得点分布について学べる授業はある？',
  ]) {
    assert.deepEqual(ask(catalog, question).表[0].行, [['応用演習']])
  }
})

test('実DBで小数や指数などのクラス指定を整数として採用しない', () => {
  const catalog = readDatabase('infoEngineering')
  const before = getCourseContentMock.mock.callCount()
  for (const description of [
    '２．５',
    '2e0',
    '2/1',
    '2-3',
    '2〜3',
    '2，5',
    '2 3',
    '+2',
    '0',
    '：abc',
  ]) {
    const response = ask(catalog, `大学院特別講義１ クラス${description}の概要は？`, '大学院')
    assert.match(response.文, /クラス番号は正の整数/u)
    assert.match(response.文, /大学院特別講義１（クラス2）/u)
    assert.deepEqual(response.表, [])
  }
  assert.equal(getCourseContentMock.mock.callCount(), before)

  ask(catalog, '大学院特別講義１（クラス番号 ： ００２）の概要は？', '大学院')
  assert.deepEqual(getCourseContentMock.mock.calls.at(-1).arguments, [catalog, key(31600001, 2)])
})

test('科目が1件だけでも不正なクラス指定は聞き返す', () => {
  const catalog = [course('研究演習', 101, 2)]
  const before = getCourseContentMock.mock.callCount()
  for (const description of ['2.0', 'A', '-2', '9007199254740993']) {
    assert.match(
      ask(catalog, `研究演習 クラス${description}の概要は？`).文,
      /クラス番号は正の整数/u,
    )
  }
  assert.equal(getCourseContentMock.mock.callCount(), before)
  assert.equal(ask(catalog, '研究演習のクラスの概要は？').表[0].表題, '基本情報')
})

test('クラスを一度だけ書いて複数の番号を挙げても先頭のクラスを選ばない', () => {
  const catalog = readDatabase('infoEngineering')
  const before = getCourseContentMock.mock.callCount()
  for (const numbers of ['２と３', '２ や ３', '２、３']) {
    const response = ask(catalog, `大学院特別講義１ クラス${numbers}の概要は？`, '大学院')
    assert.match(response.文, /クラス番号は正の整数/u)
    assert.match(response.文, /大学院特別講義１（クラス2）/u)
    assert.match(response.文, /大学院特別講義１（クラス3）/u)
    assert.deepEqual(response.表, [])
  }
  assert.equal(getCourseContentMock.mock.callCount(), before)
})

test('学習内容に合う授業の有無を丁寧語で尋ねても推薦する', () => {
  const catalog = [{ ...course('応用演習', 101), 概要: '機械学習を扱う' }]
  for (const question of ['機械学習の授業はありますか？', '機械学習の科目はありませんか？']) {
    const response = ask(catalog, question)
    assert.deepEqual(response.表, [
      { 表題: '推薦科目', 列: ['科目名'], 行: [['応用演習']], 行の書式: [noFormat] },
    ])
  }
})
