import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initialAttackConditions} from '../../previews/protection-result/protection-initial-conditions.mjs';
import {supportReasonText} from '../../previews/protection-result/protection-capabilities.mjs';
const catalog=JSON.parse(readFileSync(new URL('../../data/protection-attackers.json',import.meta.url)));
const shells=JSON.parse(readFileSync(new URL('../../data/protection-ammunition.json',import.meta.url))).shells;
const current={attacker:'germ_leopard_2a4',ammo:'120mm_dm23'};
const select=search=>initialAttackConditions({search,catalog,shells,current,minDistance:10,maxDistance:2000,distanceStep:10});
test('allowlisted precise attacker/ammunition URL selects its catalogue country and legal range',()=>{
  assert.deepEqual(select('?attacker=ussr_t_90m_2020&ammo=125mm_3bm60@534157bf75f3565c&distance=1000'),{
    country:'ussr',attacker:'ussr_t_90m_2020',ammo:'125mm_3bm60@534157bf75f3565c',distance:1000});
});
test('unknown URL identities are ignored; ammunition cannot cross vehicle boundaries',()=>{
  const baseline=select('');
  assert.deepEqual(select('?attacker=https://example.com/private&ammo=not-a-round'),baseline);
  assert.deepEqual(select('?ammo=125mm_3bm60@534157bf75f3565c'),baseline);
  const vehicle=select('?attacker=ussr_t_90m_2020');
  assert.equal(vehicle.country,'ussr');
  assert.deepEqual(select('?attacker=ussr_t_90m_2020&ammo=unlisted'),vehicle);
  assert.deepEqual(select('?attacker=USSR_T_90M_2020'),baseline);
});
test('URL distances reject nonfinite, outside-range and step-invalid values without clamping',()=>{
  for(const distance of ['','0','-10','9','2001','999999','Infinity','NaN','1001','0x3e8','1000x'])
    assert.equal(select(`?distance=${distance}`).distance,undefined,distance);
  assert.equal(select('?distance=10').distance,10);
  assert.equal(select('?distance=1000').distance,1000);
  const limited=initialAttackConditions({search:'?distance=1010',catalog,shells:[{id:current.ammo,maxDistance:1000}],current,minDistance:10,maxDistance:2000,distanceStep:10});
  assert.equal(limited.distance,undefined);
});
test('capability reasons translate known codes and hide unknown engine identifiers',()=>{
  assert.equal(supportReasonText('mass'),'缺少弹重');
  assert.equal(supportReasonText('secondary-shatter-preset'),'缺少二次破片参数');
  for(const code of ['NEW_ENGINE_CODE','missingNewParameter','part-health:private_node','x:y','engine-code'])
    assert.doesNotMatch(supportReasonText(code),/[A-Za-z_]/);
  assert.equal(supportReasonText('计算条件尚未核对'),'计算条件尚未核对');
});
