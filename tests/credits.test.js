// 不足単位数の計算（仕様書5章）と，ヘッダー・チャットの表示
import { describe, expect, test } from 'vitest'
import { GRADUATE, INTELLIGENT, startApp, SYSTEM_DESIGN } from './helpers.js'

const askShortage = async (page) => (await page.ask('あと何単位？')).表[0]

// 過去に修得した科目として，データベースにない科目を登録する
async function addPastManual(page, count, values) {
  const names = Array.from({ length: count }, (_, i) => `科目${i + 1}`)
  await page.send(['1年春学期', ...names].join('\n'))
  for (const form of page.wrapper.findAll('form.manual-form')) {
    await page.fillManualForm(form, { 単位: 2, 科目区分1: '選択', ...values })
    await form.trigger('submit')
  }
}

describe('不足単位表', () => {
  test('インテリジェント情報工学科：入れ子の区分ごとの単位', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    // 1年の必修・登録必須：必修2，1b 6，1c 4，1d 5単位
    expect(await askShortage(page)).toEqual({
      表題: '不足単位表',
      ラベル: null,
      区分: {
        必修: '2/11',
        選択: '15/117',
        '選択・A': '15/86',
        '選択・A・Ⅰ': '15/77',
        '選択・A・Ⅰ・1a': '0/2',
        '選択・A・Ⅰ・1b': '6/4',
        '選択・A・Ⅰ・1c': '4/4',
        '選択・A・Ⅰ・1d': '5/10',
        '選択・A・Ⅰ・2': '0/－',
        '選択・A・Ⅱ': '0/－',
        '選択・B': '0/22',
        '選択・B・Ⅰ': '0/8',
        '選択・B・Ⅱ': '0/4',
        '選択・B・Ⅲ': '0/10',
        '選択・B・Ⅲ・同志社科目': '0/2',
        '選択・C': '0/－',
        合計: '17/128',
      },
      不足がある区分: expect.any(Array),
    })
    const { 不足がある区分 } = await askShortage(page)
    expect([...不足がある区分].sort()).toEqual(
      [
        '必修',
        '選択',
        '選択・A',
        '選択・A・Ⅰ',
        '選択・A・Ⅰ・1a',
        '選択・A・Ⅰ・1d',
        '選択・B',
        '選択・B・Ⅰ',
        '選択・B・Ⅱ',
        '選択・B・Ⅲ',
        '選択・B・Ⅲ・同志社科目',
        '合計',
      ].sort(),
    )
    expect(page.shortage()).toBe(111)
  })

  test('情報システムデザイン学科：必要単位数がない区分も，下位の不足があれば強調する', async () => {
    const page = await startApp(SYSTEM_DESIGN, 1, '4月')
    const { 区分, 不足がある区分 } = await askShortage(page)
    expect(区分).toMatchObject({
      必修: '10/44',
      選択: '0/84',
      '選択・A・Ⅰ': '0/－',
      '選択・A・Ⅰ・1b': '0/2',
      '選択・A・Ⅰ・2': '0/40',
      '選択・A・Ⅱ': '0/－',
      合計: '10/128',
    })
    expect(不足がある区分).toContain('選択・A・Ⅰ')
    expect(不足がある区分).not.toContain('選択・A・Ⅱ')
    expect(page.shortage()).toBe(118)
  })

  test('情報工学専攻：必修・選択・合計だけを示す', async () => {
    const page = await startApp(GRADUATE, 1, '4月')
    expect(await askShortage(page)).toMatchObject({
      区分: { 必修: '0/8', 選択: '0/－', 合計: '0/30' },
      不足がある区分: ['必修', '合計'],
    })
    expect(page.shortageText()).toContain('修了まであと 30 単位（見込み）')
  })
})

describe('不足単位数の求め方', () => {
  test('合計が足りていても，下位区分の不足の合計が大きければそちらをとる', async () => {
    // 選択・Cを12単位：合計は128－12＝116，下位区分は必修11＋A 86＋B 22＝119
    const page = await startApp(INTELLIGENT, 4, '4月', { finish: false })
    await addPastManual(page, 6, { 科目区分2: 'C' })
    expect(page.shortage()).toBe(119)
    await page.send('以上')
    const { 区分 } = await askShortage(page)
    expect([区分['選択・C'], 区分.合計]).toEqual(['12/－', '12/128'])
  })

  test('専攻共通特殊講義は6単位までしか数えない', async () => {
    const names = ['情報技術', 'ナノテクノロジー', '生命科学', 'リスクマネジメント']
    const page = await startApp(GRADUATE, 2, '4月', {
      past: [['1年春学期', ...names].join('\n')],
    })
    expect((await askShortage(page)).区分).toEqual({ 必修: '0/8', 選択: '6/－', 合計: '6/30' })
    expect(page.shortage()).toBe(24)
  })

  test('修了に必要な選択科目をそろえても，必修8単位が不足として残る', async () => {
    const names = [
      '計算機アーキテクチャ特論',
      '組込みシステム特論',
      '通信工学特論Ⅰ',
      '通信工学特論Ⅱ',
      'ディジタル信号処理特論',
      '数値シミュレーション特論',
      'システム制御工学特論',
      '分散システム特論',
      'データサイエンス特論',
      'パターン認識特論',
      'システムモデリング特論',
      '知識情報処理特論',
      'コンピュータビジョン特論',
    ]
    const page = await startApp(GRADUATE, 2, '4月', { past: [['1年', ...names].join('\n')] })
    expect((await askShortage(page)).区分.合計).toBe('26/30')
    expect(page.shortage()).toBe(8)
  })

  test('履修中の科目は見込みに含め，落単にすると除く', async () => {
    const page = await startApp(INTELLIGENT, 1, '4月')
    expect(page.shortage()).toBe(111)
    await page.advance(['情報工学概論Ⅰ', 'ＣプログラミングⅠ'])
    expect(page.shortage()).toBe(114)
    expect((await askShortage(page)).区分).toMatchObject({
      必修: '1/11',
      '選択・A・Ⅰ・1c': '2/4',
      合計: '14/128',
    })
  })

  test('データベースにない科目も，選んだ区分で数える', async () => {
    const page = await startApp(SYSTEM_DESIGN, 2, '4月', { finish: false })
    await addPastManual(page, 1, { 科目区分2: 'B', 科目区分3: 'Ⅲ', 科目区分4: '同志社科目' })
    await page.send('以上')
    expect((await askShortage(page)).区分).toMatchObject({
      '選択・B': '2/22',
      '選択・B・Ⅲ': '2/10',
      '選択・B・Ⅲ・同志社科目': '2/2',
    })
  })
})

test('ヘッダーに，不足単位数と見込みの説明を示す', async () => {
  const page = await startApp(INTELLIGENT, 1, '4月')
  expect(page.shortageText()).toBe(
    '卒業まであと 111 単位（見込み） 現在の時間割の科目をすべて修得した場合の見込みです．',
  )
  await page.remove('情報工学概論Ⅰ')
  expect(page.shortage()).toBe(112)
})
