;(async () => {
  const $ = (s) => document.querySelector(s)
  const emit = (s) => window.webkit.messageHandlers.diagnostic.postMessage(s)
  const check = (v, m) => {
    if (!v) throw Error(m)
    emit('ok ' + m)
  }
  const wait = async (f) => {
    for (let i = 0; i < 130; i++) {
      if (f()) return
      await new Promise((r) => setTimeout(r, 80))
    }
    throw Error('timeout ' + f + ' ' + $('#error')?.innerText + ' ' + $('#startup')?.innerText)
  }
  try {
    await wait(() => !$('#startup'))
    const list = JSON.parse(
      await window.webkit.messageHandlers.lseTicks.postMessage({ action: 'microList' }),
    )
    const demo = !!window.practiceCheck
    if (!window.localSessions) {
      check(
        $('.micro-history[open] [data-connect]') && !$('.micro-connect').hidden,
        'personal account prompt available without a key',
      )
      if (!list.length) {
        check($('.micro-history [data-use]').hidden, 'zero bundled bars on fresh start')
        check(
          $('.micro-history [data-demo] + small').textContent.includes('generated prices') &&
            $('.micro-save small').textContent.includes('Days saved'),
          'practice and download status are distinct',
        )
        if (!demo) {
          $('.micro-history [data-close]').click()
          await wait(() => $('[data-session="Settings"]'))
          $('[data-session="Settings"]').click()
          const root = '[data-personal-markets] '
          await wait(() => $(root + 'select'))
          check(
            $(root + 'select').options.length === 8 && $(root + 'input').multiple,
            'seven FX markets, BTC and multi-file input',
          )
          const symbol = $(root + 'select')
          symbol.value = 'EURUSD'
          symbol.dispatchEvent(new Event('change'))
          const input = $(root + 'input')
          const data = new DataTransfer()
          for (const minute of [0, 1])
            data.items.add(
              new File(
                [
                  'time,open,high,low,close,volume\n2026-03-03T00:0' +
                    minute +
                    ':00Z,1.01,1.02,1.00,1.01,234\n',
                ],
                'synthetic' + minute + '.csv',
                { type: 'text/csv' },
              ),
            )
          input.files = data.files
          await input.onchange()
          check(
            $(root + '[role=status]').textContent.includes('2 minutes added'),
            'two local CSV files saved ' + $(root + '[role=status]').textContent,
          )
          return emit('PASS')
        }
        $('.micro-history [data-demo]').click()
        await wait(() => $('#start'))
        check(
          $('#source').value === 'pair-demo-1' && $('#date').value === '2026-11-30',
          'separate practice source and start date',
        )
        check(
          $('#marketInfo').textContent.includes('Generated candles'),
          'synthetic label before replay',
        )
        $('#start').click()
      } else {
        check(list.length === 2, 'both contracts in native cache')
        check(
          $('.micro-history [data-use]').innerText.includes('MNQ + MES'),
          'paired 1s replay offered',
        )
        $('.micro-history [data-use]').click()
        await wait(() => $('#start'))
        check(
          $('#source').value === 'pair-lse-1' && $('#date').value === '2019-05-06',
          'LSE week selected',
        )
        $('#start').click()
      }
    } else {
      const db = window.localSessions
      const s = db.items.find((i) => i.id === db.last)
      check(
        s.source === (demo ? 'pair-demo-1' : 'pair-lse-1') &&
          s.at === (demo ? Date.UTC(2026, 10, 30, 9, 30) : Date.UTC(2019, 4, 6, 9, 30)) / 1000 &&
          s.base === 1,
        'paired personal source and ET time survive restart',
      )
    }
    await wait(() => $('#top .market'))
    check(
      $('#charts').innerText.includes(demo ? 'Generated prices' : 'London Strategic Edge'),
      'provider label on chart',
    )
    await wait(() => $('#saved')?.innerText === 'Saved')
    check($('#saved').innerText === 'Saved', 'native save accepted')
    if (demo && !window.localSessions) {
      $('#top [data-do="settings"]').click()
      await wait(() => $('#chartSettings .template'))
      check(!$('#chartSettings [name=dataWicks]').checked, 'automatic wick off by default')
      $('#chartSettings .template').click()
      await wait(() => document.querySelectorAll('[data-preset]').length === 20)
      const preset = $('[data-preset]')
      preset.click()
      const paper = $('#chartSettings [name=bg]').value
      $('#chartSettings').requestSubmit()
      await wait(() => !$('#modal').open)
      check(
        [...document.querySelectorAll('#charts [style]')].some(
          (node) => node.style.getPropertyValue('--paper').trim().toLowerCase() === paper,
        ),
        'template applied to live chart',
      )
      $('#trade').click()
      await wait(() => $('#orderQty'))
      const qty = $('#orderQty')
      qty.value = '3'
      qty.dispatchEvent(new Event('input', { bubbles: true }))
      check(
        !$('#orderSubmit').disabled,
        'three-unit simulated order ready ' + $('#orderError').textContent,
      )
      $('#orderSubmit').click()
      await wait(() => !$('#position').hidden)
      $('#orderPartials').click()
      await wait(() => $('.partial-exits [data-add]'))
      const apply = () => $('.partial-exits [data-apply]')
      $('.partial-exits [data-add]').click()
      check(
        document.querySelectorAll('.partial-exits [data-qty]').length === 2,
        'second partial target',
      )
      const first = $('.partial-exits [data-qty]')
      const set = (n) => {
        first.value = n
        first.dispatchEvent(new Event('input', { bubbles: true }))
      }
      set(3)
      check(apply().disabled && $('.px-error').textContent, 'oversize exit blocked')
      set(1)
      check(!apply().disabled, 'two valid partial limits')
      apply().click()
      await wait(() => document.querySelectorAll('[data-level=partial]').length >= 2)
      $('[data-trade=remove-partial]').click()
      await wait(() => $('#orderPartials').textContent.includes('1'))
      $('#orderPartials').click()
      $('.partial-exits [data-mode=market]').click()
      check(
        !apply().disabled && apply().textContent.includes('1 MNQ'),
        'review a reduce-only market exit',
      )
      apply().click()
      await wait(() => $('#orderPosition').textContent.includes('2 MNQ'))
      check(
        $('#orderPartials').textContent.includes('1'),
        'remaining quantity and one target retained',
      )
      $('#orderClose').click()
    } else if (demo) {
      const session = window.localSessions.items.find(
        (item) => item.id === window.localSessions.last,
      )
      check(
        session.account.open?.qty === 2 &&
          session.account.open.exitTargets?.length === 1 &&
          session.account.trades.length === 1,
        'restart preserves partial, remaining order and journal',
      )
    }
    const about = document.querySelector('[data-do="about"]')
    check(!!about, 'data and controls available')
    about.click()
    await wait(() => $('#openLicenses'))
    check(
      $('#chartProvider')?.href === 'https://www.tradingview.com/',
      'chart attribution and local license action',
    )
    check(
      $('#showSource')?.onclick && $('#showSource').parentElement.innerText.includes('CC BY 4.0'),
      'source action and soundtrack license',
    )
    await new Promise((r) => setTimeout(r, 200))
    emit('PASS')
  } catch (e) {
    emit('FAIL ' + e.message)
  }
})()
