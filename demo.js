const examples = new URL('examples/', document.currentScript.src)
const find = selector => document.querySelector(selector)
const slider = find('[type=range]')
const samples = document.querySelectorAll('[data-sample]')
const file = find('#file')
const statusText = find('[role=status]')
const section = find('section')
slider.oninput = () => section.style.setProperty('--split', slider.value + '%')

async function image(url) {
  const img = new Image()
  img.src = url
  await img.decode()
  return img
}

let request = 0
async function show(sample, upload) {
  const current = ++request
  statusText.textContent = 'Reading page…'
  let local
  try {
    if (upload && (!/^image\/(jpeg|png|webp)$/.test(upload.type) || upload.size > 25 * 1024 * 1024))
      throw new Error('Choose a JPEG, PNG or WebP up to 25 MB.')
    if (upload) local = URL.createObjectURL(upload)
    const img = await image(local || new URL(sample + '.webp', examples))
    if (current !== request) return
    const scale = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight))
    const original = document.createElement('canvas')
    original.width = Math.max(1, Math.round(img.naturalWidth * scale))
    original.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = original.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, original.width, original.height)
    ctx.drawImage(img, 0, 0, original.width, original.height)

    // Browsers can block pixel reads from adjacent files on disk. For
    // file:// samples only, show the saved result. User files always run.
    const offline = sample && location.protocol === 'file:'
    const restored = offline
      ? await image(new URL(sample + '-restored.webp', examples))
      : Papero.restorePage(original)
    if (current !== request) return
    if (offline) restored.alt = 'Restored sample'
    section.style.setProperty('--ratio', original.width / original.height)
    find('#before').replaceChildren(original)
    find('#after').replaceChildren(restored)
    slider.value = 50
    slider.oninput()
    for (const button of samples)
      button.setAttribute('aria-pressed', String(button.dataset.sample === sample))
    statusText.textContent = offline ? 'Saved example · Open an image to run the engine.' : 'Drag the divider to compare.'
  } catch (error) {
    if (current === request)
      statusText.textContent = error.message.startsWith('Choose') ? error.message : 'Couldn’t read this image. Try another scan.'
  } finally {
    if (local) URL.revokeObjectURL(local)
  }
}
for (const button of samples) button.onclick = () => show(button.dataset.sample)
find('#open').onclick = () => file.click()
file.onchange = () => {
  if (file.files.length) show(null, file.files[0])
  file.value = ''
}
show('floral')
