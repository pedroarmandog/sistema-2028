"use strict";
const S = require("./contexto");
async function validar(ERP, empresa, ctx = {}) {
  const emp = Number(empresa);
  if (!Number.isSafeInteger(emp) || emp < 1)
    throw S.falha("Empresa obrigatória para a mensagem.", 403);
  let cliente, pet, ag;
  for (const [campo, Model] of [
    ["clienteId", ERP.Cliente],
    ["petId", ERP.Pet],
    ["agendamentoId", ERP.Agendamento],
  ])
    if (ctx?.[campo]) {
      const r = await S.proprio(Model, ctx[campo], emp);
      if (campo === "clienteId") cliente = r;
      if (campo === "petId") pet = r;
      if (campo === "agendamentoId") ag = r;
    }
  if (cliente && pet && Number(pet.cliente_id) !== Number(cliente.id))
    throw S.falha("Pet e tutor não correspondem.", 409);
  if (ag && pet && Number(ag.petId) !== Number(pet.id))
    throw S.falha("Agendamento e pet não correspondem.", 409);
  return emp;
}
module.exports = { validar };
