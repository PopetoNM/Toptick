const { ipcRenderer } = require('electron')
window.addEventListener('DOMContentLoaded', () => {
  const input = document.querySelector('input')
  function finish(value) {
    input.value = ''
    ipcRenderer.send('lse:input', value)
  }
  document.querySelector('form').onsubmit = (e) => {
    e.preventDefault()
    finish(input.value)
  }
  document.querySelector('[type=button]').onclick = () => finish(null)
  window.onkeydown = (e) => {
    if (e.key === 'Escape') finish(null)
  }
  input.focus()
})
