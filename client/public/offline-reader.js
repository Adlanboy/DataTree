import { readOffline } from "./offline-store.js";

const form = document.getElementById("device-form");
const list = document.getElementById("device-files");
const status = document.getElementById("device-status");
let current = 0;
function lock() {
  current++;
  form.reset();
  list.replaceChildren();
  status.textContent = "";
}
window.addEventListener("pagehide", lock);
document.addEventListener("visibilitychange", () => { if (document.hidden) lock(); });
document.getElementById("device-lock").addEventListener("click",lock);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const ticket = ++current;
  const pass = document.getElementById("device-phrase").value;
  document.getElementById("device-phrase").value = "";
  list.replaceChildren();
  status.textContent = "Desbloqueando…";
  try {
    const files = await readOffline(document.getElementById("device-account").value,pass);
    if (current !== ticket) return;
    status.textContent = files.length ? "" : "Nenhum arquivo disponível para essa combinação.";
    for (const file of files) {
      const item = document.createElement("li");
      const description = document.createElement("p");
      description.textContent = file.name + " · " + new Date(file.saved).toLocaleDateString("pt-BR");
      const save = document.createElement("button");
      save.textContent = "Baixar";
      save.addEventListener("click",async () => {
        try { await file.download(); }
        catch { status.textContent = "Não foi possível verificar a cópia local."; }
      });
      const remove = document.createElement("button");
      remove.textContent = "Remover cópia local";
      remove.addEventListener("click",async () => {
        if (!window.confirm("Apagar apenas a cópia deste dispositivo?")) return;
        try { await file.remove(); item.remove(); }
        catch { status.textContent = "Falha ao remover a cópia."; }
      });
      item.append(description,save,remove);
      list.append(item);
    }
  } catch { status.textContent = "Armazenamento indisponível ou frase inválida."; }
});
