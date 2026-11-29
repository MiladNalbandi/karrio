export function useCarrierConnections() {
  return { query: {}, user_connections: [{ carrier_name: "dhl_express", carrier_id: "dhl" }, { carrier_name: "ups", carrier_id: "ups" }, { carrier_name: "fedex", carrier_id: "fedex" }] };
}
