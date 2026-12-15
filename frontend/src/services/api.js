// Shared API helper. Base URL comes from the environment (never hardcode it).
// frontend/.env  ->  VITE_API_BASE_URL=http://localhost:5000/api
const BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
  } catch {
    const err = new Error("Cannot reach the server. Check your connection and try again.");
    err.status = 0;
    throw err;
  }

  let body = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON response; handled below
  }

  if (!res.ok || !body || body.success === false) {
    const err = new Error(body?.message || "Something went wrong. Please try again.");
    err.status = res.status;
    throw err;
  }
  return body.data;
}

export const getDentists = () => request("/dentists");

export const getAvailability = (dentistId, date) =>
  request(
    `/availability?dentistId=${encodeURIComponent(dentistId)}&date=${encodeURIComponent(date)}`
  );

export const createAppointment = (payload) =>
  request("/appointments", { method: "POST", body: JSON.stringify(payload) });

export const getAppointments = (dentistId, date) =>
  request(
    `/appointments?dentistId=${encodeURIComponent(dentistId)}&date=${encodeURIComponent(date)}`
  );

export const cancelAppointment = (id) =>
  request(`/appointments/${encodeURIComponent(id)}/cancel`, { method: "PATCH" });
