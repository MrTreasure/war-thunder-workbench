const status = document.querySelector('#copy-status');
const manual = document.querySelector('#manual-url');
for (const button of document.querySelectorAll('[data-mission-url]')) {
  button.addEventListener('click', async () => {
    const url = new URL(button.dataset.missionUrl, window.location.href).href;
    try {
      await navigator.clipboard.writeText(url);
      manual.hidden = true;
      status.textContent = `已复制${button.dataset.label}任务地址。在战雷“通过 URL 加载任务”中粘贴。`;
    } catch {
      status.textContent = '自动复制未成功，请复制下面选中的完整地址。';
      manual.hidden = false;
      manual.value = url;
      manual.focus();
      manual.select();
    }
  });
}
