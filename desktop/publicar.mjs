// Publica o site para o programa (.exe): copia os arquivos do site para a pasta
// "Inventario TI - publicado" do OneDrive. O OneDrive leva para quem tem a pasta sincronizada,
// e o programa aberto mostra "Nova versão disponível".
// Uso: node desktop/publicar.mjs
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const projeto = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = JSON.parse(readFileSync(join(projeto, "desktop", "arquivos-site.json"), "utf8"));
const raizOneDrive = process.env.OneDriveCommercial || process.env.OneDrive || join(homedir(), "OneDrive - Santorini");
const destino = join(raizOneDrive, site.pastaPublicacao);

const faltando = site.arquivos.filter((f) => !existsSync(join(projeto, f)));
if (faltando.length) {
  console.error("Arquivos do site não encontrados: " + faltando.join(", "));
  process.exit(1);
}
mkdirSync(destino, { recursive: true });
for (const f of site.arquivos) copyFileSync(join(projeto, f), join(destino, f));
// versao.json por último: é o sinal para o programa de que a versão nova chegou inteira
const versao = { publicadoEm: new Date().toISOString(), arquivos: site.arquivos.length };
writeFileSync(join(destino, "versao.json"), JSON.stringify(versao, null, 2));
console.log(`Publicado em ${destino}\n${site.arquivos.length} arquivos · ${new Date(versao.publicadoEm).toLocaleString("pt-BR")}`);
