import assert from "node:assert/strict";
import test from "node:test";
import { parseStorePrice } from "./store-prices.mjs";

const title = "F/A-18D Pack";
const render = (cartItemId, name = title) => `
  <div class="shop__title">${name}</div>
  <div class="shop-buy">
    <div class="shop-buy__price">585 CN&yen;</div>
    <div data-cart-item-id="${cartItemId}"></div>
  </div>`;

test("accepts a matching product and cart ID", () => {
  assert.equal(parseStorePrice(render("15940"), "15940").regularAmountCents, 58500);
});

test("accepts a known localized SKU only for the verified product title", () => {
  const knownIdentity = { title, cartItemId: "15948" };
  assert.equal(parseStorePrice(render("15948"), "15940", knownIdentity).regularAmountCents, 58500);
  assert.throws(() => parseStorePrice(render("15948"), "15940"), /different product/);
  assert.throws(
    () => parseStorePrice(render("15949"), "15940", knownIdentity),
    /different product/,
  );
  assert.throws(
    () => parseStorePrice(render("15948", "Different Pack"), "15940", knownIdentity),
    /different product/,
  );
});

test("a USD-only response never becomes a CNY quote", () => {
  const html = render("15948").replace("585 CN&yen;", "$79.99");
  const result = parseStorePrice(html, "15940", { title, cartItemId: "15948" });
  assert.equal(result.status, "unavailable");
  assert.equal(result.amountCents, null);
});

test("a listed preorder remains distinct from an immediately available pack", () => {
  const result = parseStorePrice(render("16139", "Pre-order - MiG-29M2 Pack"), "16139");
  assert.equal(result.amountCents, 58500);
  assert.equal(result.availability, "preorder");
  assert.equal(parseStorePrice(render("15940"), "15940").availability, undefined);
});
