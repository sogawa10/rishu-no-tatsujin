// 入学から最終学年の9月までの通し
import { expect, test } from 'vitest'
import { loadData } from '../src/logic/courseData.js'
import { GRADUATE, INTELLIGENT, openApp, startApp, SYSTEM_DESIGN } from './helpers.js'

// 学期ごとに必ず成り立つこと
async function checkState(page, program) {
  const { records, manualCourses, meta } = page.store
  const { データベース: database } = loadData(program)
  const find = (row) =>
    database.find(
      ({ 科目コード, クラス }) => 科目コード === row.科目コード && クラス === row.クラス,
    )

  // ヘッダーとチャットの不足単位数が一致する
  const reply = await page.ask('この時間割で大丈夫？')
  const goal = program === GRADUATE ? '修了' : '卒業'
  expect(reply.文).toContain(
    page.shortage() === 0 ? `${goal}要件を満たします` : `${goal}まであと${page.shortage()}単位です`,
  )

  for (const term of ['春', '秋']) {
    const inTerm = (row) => row.学年 === meta.現在の学年 && row.学期 === term
    const courses = records.filter(inTerm).map(find)
    expect(courses.every(({ 開講期間 }) => 開講期間 === term)).toBe(true)
    // 同じコマに2科目以上入らない
    const slots = courses.flatMap(({ 開講コマ }) =>
      開講コマ.flatMap(([day, periods]) => (periods ?? []).map((period) => `${day}${period}`)),
    )
    expect(new Set(slots).size).toBe(slots.length)
  }

  if (program !== GRADUATE) {
    const credits = (term) =>
      [...records.map((row) => ({ ...find(row), ...row })), ...manualCourses]
        .filter((row) => row.学年 === meta.現在の学年 && (!term || row.学期 === term))
        .reduce((sum, { 単位 }) => sum + 単位, 0)
    expect(credits('春')).toBeLessThanOrEqual(30)
    expect(credits('秋')).toBeLessThanOrEqual(30)
    expect(credits()).toBeLessThanOrEqual(48)
    expect(courses(records, find, meta.現在の学年)).toBe(true)
  }

  // 同じ科目を2回修得しない
  const passed = records.filter(({ 修得状況 }) => 修得状況 !== '落単')
  expect(new Set(passed.map(({ 科目コード }) => 科目コード)).size).toBe(passed.length)
}

// 配当年次が現在の学年以下の科目だけか
function courses(records, find, year) {
  return records.map(find).every(({ 配当年次 }) => 配当年次 <= year)
}

// 学部：データベースにないB群の科目を手で入力し，残りは時間割案で登録する
const B_COURSES = {
  1: { Ⅰ: 4, Ⅱ: 1 },
  2: { Ⅱ: 1 },
}

test.each([INTELLIGENT, SYSTEM_DESIGN])('%s：4年間で卒業要件を満たす', async (program) => {
  let page = await startApp(program, 1, '4月')
  let shortage = page.shortage()
  for (const year of [1, 2, 3, 4]) {
    for (const [category, count] of Object.entries(B_COURSES[year] ?? {})) {
      for (let i = 1; i <= count; i++) {
        const error = await page.addManual(null, null, {
          科目名: `B群${category}の科目${year}-${i}`,
          単位: 2,
          科目区分1: '選択',
          科目区分2: 'B',
          科目区分3: category,
          開講曜日: '集中',
        })
        expect(error).toBeNull()
      }
    }
    if (year === 4) {
      expect(await page.add(null, null, `卒業論文Ⅰ（クラス${thesisClass(program)}）`)).toBeNull()
      await page.tab('秋').trigger('click')
      expect(await page.add(null, null, `卒業論文Ⅱ（クラス${thesisClass(program)}）`)).toBeNull()
    }
    const plan = await page.ask('今年の時間割を組んで')
    if (plan.登録ボタン) await page.registerPlan(plan)
    await checkState(page, program)
    expect(page.shortage()).toBeLessThanOrEqual(shortage)
    shortage = page.shortage()

    await page.advance()
    // すべて修得したので，見込みは変わらない
    expect(page.shortage()).toBe(shortage)
    await checkState(page, program)
    page = await openApp()
    if (year < 4) {
      await page.advance()
      shortage = page.shortage()
    }
  }
  expect(page.meta()[1]).toBe('4年 9月 時点')
  expect(page.shortage()).toBe(0)
  expect((await page.ask('この時間割で大丈夫？')).文).toContain(
    'この時間割をすべて修得すれば，卒業要件を満たします．',
  )
})

function thesisClass(program) {
  return program === INTELLIGENT ? '14' : '301'
}

test('情報工学専攻：2年間で修了要件を満たす', async () => {
  let page = await startApp(GRADUATE, 1, '4月')
  const research = async (spring, autumn) => {
    expect(await page.add(null, null, `情報工学研究実験${spring}（クラス10）`)).toBeNull()
    await page.tab('秋').trigger('click')
    expect(await page.add(null, null, `情報工学研究実験${autumn}（クラス10）`)).toBeNull()
  }
  await research('Ⅰ', 'Ⅱ')
  const plan = await page.ask('今年の時間割を組んで')
  await page.registerPlan(plan)
  // 必修4単位が2年に残る
  expect(page.shortage()).toBe(4)
  await checkState(page, GRADUATE)
  await page.advance()
  await page.advance()
  expect(page.meta()[1]).toBe('2年 4月 時点')

  page = await openApp()
  await research('Ⅲ', 'Ⅳ')
  expect(page.shortage()).toBe(0)
  await checkState(page, GRADUATE)
  await page.advance()
  expect((await page.ask('この時間割で大丈夫？')).文).toContain(
    'この時間割をすべて修得すれば，修了要件を満たします．',
  )
})

test.each([INTELLIGENT, SYSTEM_DESIGN])('%s：落単した必修を次の年に取り直す', async (program) => {
  const name = program === INTELLIGENT ? 'データベースシステム' : 'データ工学'
  const [day, period] = program === INTELLIGENT ? ['月', 2] : ['木', 2]
  const page = await startApp(program, 2, '4月')
  const before = page.shortage()
  await page.advance([name])
  expect(page.shortage()).toBe(before + 2)
  await page.advance()
  expect(page.meta()[1]).toBe('3年 4月 時点')
  // 自動で登録するのは今の学年に配当された必修だけなので，自分で登録する
  expect(page.courseNames()).not.toContain(name)
  const shortage = page.shortage()
  expect(await page.add(day, period, name)).toBeNull()
  expect(page.shortage()).toBe(shortage - 2)
  await checkState(page, program)
})
