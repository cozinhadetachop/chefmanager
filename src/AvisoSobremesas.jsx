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
    const hoje = dataLocalISO();
    const limite = adicionarDias(hoje, 2);

    const { data, error } = await supabase
      .from("rastreabilidade_sobremesas")
      .select("id,identificacao,validade,stock,quantidade_unidades,responsavel")
      .lte("validade", limite)
      .order("validade", { ascending: true })
      .limit(100);

    if (error) {
      console.error("Não foi possível carregar alertas de sobremesas:", error);
      setErro("Não foi possível atualizar os avisos de validade.");
      return;
    }

    setErro("");
    setSobremesas((data || []).filter(item => {
      if (item.stock === null || item.stock === undefined || item.stock === "") return true;
      const stock = Number(item.stock);
      return !Number.isFinite(stock) || stock > 0;
    }));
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
                  <strong style={{ color: expirada ? "#a62019" : "#7a5900" }}>
                    {textoEstado(item.validade, hoje)}
                  </strong>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
