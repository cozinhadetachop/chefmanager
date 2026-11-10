import { useEffect, useMemo, useState } from "react";
import { supabase } from "./supabaseClient";

const DIA_MS = 24 * 60 * 60 * 1000;

function dataLocalISO(data = new Date()) {
  const pad = valor => String(valor).padStart(2, "0");
  return `${data.getFullYear()}-${pad(data.getMonth() + 1)}-${pad(data.getDate())}`;
}

function adicionarDias(dataISO, dias) {
  const [ano, mes, dia] = dataISO.split("-").map(Number);
  const data = new Date(ano, mes - 1, dia);
  data.setDate(data.getDate() + dias);
  return dataLocalISO(data);
}

function diasEntre(deISO, ateISO) {
  const [a1, m1, d1] = deISO.split("-").map(Number);
  const [a2, m2, d2] = ateISO.split("-").map(Number);
  const de = new Date(a1, m1 - 1, d1);
  const ate = new Date(a2, m2 - 1, d2);
  return Math.round((ate - de) / DIA_MS);
}

function textoEstado(validade, hoje) {
  const dias = diasEntre(hoje, validade);
  if (dias < 0) {
    const atraso = Math.abs(dias);
    return atraso === 1 ? "Validade ultrapassada há 1 dia" : `Validade ultrapassada há ${atraso} dias`;
  }
  if (dias === 0) return "Expira hoje";
  if (dias === 1) return "Expira amanhã";
  return `Expira em ${dias} dias`;
}

export default function AvisoSobremesas() {
  const [sobremesas, setSobremesas] = useState([]);
  const [erro, setErro] = useState("");

  async function carregar() {
    const { data, error } = await supabase.rpc("sobremesas_alertas");

    if (error) {
      console.error("Não foi possível carregar alertas de sobremesas:", error);
      setErro("Não foi possível atualizar os avisos de validade.");
      return;
    }

    setErro("");
    setSobremesas(Array.isArray(data) ? data : []);
  }

  async function fecharComoVendido(item) {
    if (!window.confirm(`Confirmar que ${item.identificacao || "esta sobremesa"} foi totalmente vendida?`)) return;

    const { error } = await supabase.rpc("fechar_alerta_sobremesa", {
      p_id: item.id,
      p_destino: "vendido",
      p_quantidade_descartada: null
    });

    if (error) {
      console.error(error);
      alert("Não foi possível fechar o alerta como vendido.");
      return;
    }

    await carregar();
  }

  async function fecharComoDescartado(item) {
    const sugestao =
      item.stock !== null && item.stock !== undefined && item.stock !== ""
        ? String(item.stock)
        : "";

    const resposta = window.prompt(
      `Quantas unidades de ${item.identificacao || "sobremesa"} foram deitadas fora?`,
      sugestao
    );
    if (resposta === null) return;

    const quantidade = Number(String(resposta).replace(",", "."));
    if (!Number.isFinite(quantidade) || quantidade < 0) {
      alert("Indica uma quantidade válida, igual ou superior a zero.");
      return;
    }

    if (!window.confirm(`Registar ${quantidade} unidade(s) deitadas fora?`)) return;

    const { error } = await supabase.rpc("fechar_alerta_sobremesa", {
      p_id: item.id,
      p_destino: "descartado",
      p_quantidade_descartada: quantidade
    });

    if (error) {
      console.error(error);
      const msg = String(error.message || "");
      if (msg.includes("QUANTIDADE_SUPERIOR_AO_STOCK")) {
        alert("A quantidade deitada fora não pode ser superior ao stock registado.");
      } else {
        alert("Não foi possível registar o desperdício.");
      }
      return;
    }

    await carregar();
  }

  useEffect(() => {
    carregar();

    const intervalo = window.setInterval(carregar, 60_000);
    const aoFocar = () => carregar();
    window.addEventListener("focus", aoFocar);

    return () => {
      window.clearInterval(intervalo);
      window.removeEventListener("focus", aoFocar);
    };
  }, []);

  const hoje = dataLocalISO();

  const ordenadas = useMemo(() => {
    return sobremesas
      .slice()
      .sort((a, b) => String(a.validade).localeCompare(String(b.validade)));
  }, [sobremesas]);

  if (!ordenadas.length && !erro) return null;

  const temExpiradas = ordenadas.some(item => item.validade < hoje);

  return (
    <div style={{ maxWidth: 1040, margin: "14px auto 0", padding: "0 18px", boxSizing: "border-box" }}>
      {erro && (
        <div style={{
          padding: "10px 12px",
          borderRadius: 12,
          border: "1px solid #e2c9a6",
          background: "#fff8e8",
          color: "#6f5200",
          fontWeight: 700
        }}>
          ⚠️ {erro}
        </div>
      )}

      {!!ordenadas.length && (
        <div style={{
          padding: 14,
          borderRadius: 16,
          border: `2px solid ${temExpiradas ? "#c7382f" : "#d49a00"}`,
          background: temExpiradas ? "#fff1f0" : "#fff8e1",
          boxShadow: "0 6px 18px rgba(80,60,20,.08)"
        }}>
          <div style={{ fontWeight: 800, fontSize: 17, marginBottom: 8 }}>
            {temExpiradas ? "🚨 Sobremesas com validade ultrapassada / próxima" : "⚠️ Sobremesas perto do fim da validade"}
          </div>

          <div style={{ display: "grid", gap: 7 }}>
            {ordenadas.map(item => {
              const expirada = item.validade < hoje;
              return (
                <div
                  key={item.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    alignItems: "center",
                    flexWrap: "wrap",
                    padding: "8px 10px",
                    borderRadius: 10,
                    background: expirada ? "rgba(199,56,47,.08)" : "rgba(212,154,0,.10)"
                  }}
                >
                  <div>
                    <strong>{item.identificacao || "Sobremesa"}</strong>
                    <span style={{ marginLeft: 8, fontSize: 13 }}>
                      Validade: {new Date(item.validade + "T00:00:00").toLocaleDateString("pt-PT")}
                    </span>
                    {item.stock !== null && item.stock !== undefined && item.stock !== "" && (
                      <span style={{ marginLeft: 8, fontSize: 13 }}>Stock: {item.stock}</span>
                    )}
                  </div>
                  <div style={{ display: "grid", gap: 7, justifyItems: "end" }}>
                    <strong style={{ color: expirada ? "#a62019" : "#7a5900" }}>
                      {textoEstado(item.validade, hoje)}
                    </strong>
                    <div style={{ display: "flex", gap: 7, flexWrap: "wrap", justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        onClick={() => fecharComoVendido(item)}
                        style={{
                          minHeight: 36,
                          padding: "7px 10px",
                          borderRadius: 9,
                          border: "1px solid #536b45",
                          background: "#536b45",
                          color: "white",
                          fontWeight: 750,
                          cursor: "pointer"
                        }}
                      >
                        ✅ Tudo vendido
                      </button>
                      <button
                        type="button"
                        onClick={() => fecharComoDescartado(item)}
                        style={{
                          minHeight: 36,
                          padding: "7px 10px",
                          borderRadius: 9,
                          border: "1px solid #b42318",
                          background: "white",
                          color: "#b42318",
                          fontWeight: 750,
                          cursor: "pointer"
                        }}
                      >
                        🗑️ Deitado fora
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
