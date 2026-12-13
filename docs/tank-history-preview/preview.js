import catalog from "history-catalog";

const gallery = document.querySelector("#gallery");
const search = document.querySelector("#search");
const country = document.querySelector("#country");
const branch = document.querySelector("#branch");
const dialog = document.querySelector("#detail");
const descriptions = new Map(catalog.descriptions.map((entry) => [entry.id, entry]));
let view = "photos";

const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const normalized = (value) => String(value).toLocaleLowerCase().replace(/[\s\-—（）()“”".]/g, "");
const countryName = (entry) => catalog.countries[entry.country];
const link = (url, label) => `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`;

function render() {
  const query = normalized(search.value);
  const rows = catalog[view].filter((entry) => (country.value === "all" || entry.country === country.value) && (branch.value === "all" || (entry.branch || "ground") === branch.value) && normalized([entry.title, entry.aliases || "", countryName(entry)].join(" ")).includes(query));
  gallery.classList.toggle("description-view", view === "descriptions");
  gallery.innerHTML = rows.map((entry) => {
    if (view === "descriptions") return `<article class="description-card"><p class="country-label">${escape(countryName(entry))}</p><h2>${escape(entry.title)}</h2><p class="summary">${escape(entry.summary)}</p>${link(entry.source, "英文介绍存档")}</article>`;
    const summary = descriptions.get(entry.descriptionId)?.summary || entry.caption;
    return `<article class="archive-card"><button class="photo-button" data-photo="${escape(entry.id)}" aria-label="放大${escape(entry.title)}的历史照片"><img src="${escape(entry.src)}" alt="${escape(entry.title)}：${escape(entry.caption)}" loading="lazy" decoding="async" width="640" height="420"><span class="zoom-mark" aria-hidden="true">放大照片</span></button><div class="card-copy"><p class="country-label">${escape(countryName(entry))}</p><h2>${escape(entry.title)}</h2><p class="card-summary">${escape(summary)}</p>${entry.credit ? `<p class="photo-credit">${escape(entry.credit)}</p>` : ""}<div class="card-actions"><button data-photo="${escape(entry.id)}" aria-label="查看${escape(entry.title)}的照片和介绍">照片与介绍</button>${link(entry.photoSource, "图片来源")}</div></div></article>`;
  }).join("");
  document.querySelector("#empty").hidden = rows.length !== 0;
  document.querySelector("#result-count").textContent = `${rows.length} ${view === "photos" ? "张照片" : "辆载具"}`;
  document.querySelector("#view-note").textContent = view === "photos" ? "照片可点开放大，载具关联按原图注或家族注明。" : "据旧游戏英文介绍整理的现代中文摘要。";
}

function openPhoto(id) {
  const photo = catalog.photos.find((entry) => entry.id === id);
  if (!photo) return;
  const image = document.createElement("img");
  image.src = photo.src;
  image.alt = `${photo.title}：${photo.caption}`;
  document.querySelector("#detail-photo").replaceChildren(image);
  document.querySelector("#detail-country").textContent = countryName(photo);
  document.querySelector("#detail-title").textContent = photo.title;
  document.querySelector("#detail-caption").textContent = photo.caption;
  const summary = descriptions.get(photo.descriptionId)?.summary;
  document.querySelector("#detail-summary").textContent = summary || "本图暂按家族或来源标注展示；可在「载具介绍」中查阅已收录的中文摘要。";
  document.querySelector("#detail-identity").textContent = photo.identity;
  document.querySelector("#detail-credit").textContent = photo.credit || `图片来源标记：${photo.license}`;
  document.querySelector("#detail-links").innerHTML = [link(photo.src, "查看原尺寸"), link(photo.articleSource, "载具资料来源"), link(photo.photoSource, "照片来源")].join("");
  dialog.showModal();
}

document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => {
  view = button.dataset.view;
  document.querySelectorAll("[data-view]").forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
  render();
}));
search.addEventListener("input", render);
country.addEventListener("change", render);
branch.addEventListener("change", render);
gallery.addEventListener("click", (event) => {
  const button = event.target.closest("[data-photo]");
  if (button) openPhoto(button.dataset.photo);
});
document.querySelector("#reset").addEventListener("click", () => { search.value = ""; country.value = "all"; branch.value = "all"; render(); search.focus(); });
document.querySelector("#close-detail").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  if (event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
});
render();
