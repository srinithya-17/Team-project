import { useCallback, useEffect, useMemo, useState } from "react";
import { getDentists, getAvailability, createAppointment } from "../services/api";

const CLINIC_TZ = "Asia/Kolkata";
const MAX_DAYS_AHEAD = 14;

// Today's date in the clinic timezone as YYYY-MM-DD.
function clinicToday() {
  return new Date().toLocaleDateString("en-CA", { timeZone: CLINIC_TZ });
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// "16:30" -> "4:30 PM"
function formatSlot(slot) {
  const [h, m] = slot.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function formatDate(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

// The API returns slots + working-day info. Accept the likely shapes so the page
// keeps working while Members 3 and 4 finalise the exact response.
function normalizeAvailability(data) {
  const rawSlots = Array.isArray(data) ? data : data?.slots || data?.availableSlots || [];
  const slots = rawSlots
    .map((s) => (typeof s === "string" ? s : s?.slot || s?.time))
    .filter(Boolean);
  return {
    slots,
    message: data?.message || data?.reason || "",
    isWorkingDay: data?.isWorkingDay !== false,
  };
}

const emptyForm = { patientName: "", phone: "", reason: "" };

export default function PatientBooking() {
  const today = useMemo(clinicToday, []);
  const maxDate = useMemo(() => addDays(today, MAX_DAYS_AHEAD), [today]);

  const [dentists, setDentists] = useState([]);
  const [dentistsLoading, setDentistsLoading] = useState(true);
  const [dentistsError, setDentistsError] = useState("");

  const [dentistId, setDentistId] = useState("");
  const [date, setDate] = useState("");

  const [availability, setAvailability] = useState(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState("");
  const [selectedSlot, setSelectedSlot] = useState("");

  const [form, setForm] = useState(emptyForm);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmation, setConfirmation] = useState(null);

  // Load dentists once.
  useEffect(() => {
    let active = true;
    getDentists()
      .then((data) => active && setDentists(Array.isArray(data) ? data : []))
      .catch((e) => active && setDentistsError(e.message))
      .finally(() => active && setDentistsLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const dateInRange = date >= today && date <= maxDate;

  const loadSlots = useCallback(async () => {
    if (!dentistId || !date || !(date >= today && date <= maxDate)) {
      setAvailability(null);
      return;
    }
    setSlotsLoading(true);
    setSlotsError("");
    try {
      const data = await getAvailability(dentistId, date);
      setAvailability(normalizeAvailability(data));
    } catch (e) {
      setAvailability(null);
      setSlotsError(e.message);
    } finally {
      setSlotsLoading(false);
    }
  }, [dentistId, date, today, maxDate]);

  // Reload slots whenever dentist or date changes.
  useEffect(() => {
    setSelectedSlot("");
    setFormError("");
    loadSlots();
  }, [loadSlots]);

  function handleChange(e) {
    const { name, value } = e.target;
    const next = name === "phone" ? value.replace(/\D/g, "").slice(0, 10) : value;
    setForm((f) => ({ ...f, [name]: next }));
    setFieldErrors((errs) => ({ ...errs, [name]: "" }));
  }

  function validate() {
    const errs = {};
    if (!dentistId) errs.dentist = "Choose a dentist.";
    if (!date) errs.date = "Choose a date.";
    else if (!dateInRange) errs.date = `Choose a date from today to ${formatDate(maxDate)}.`;
    if (!selectedSlot) errs.slot = "Select a time slot.";
    if (!form.patientName.trim()) errs.patientName = "Enter your full name.";
    if (!/^\d{10}$/.test(form.phone)) errs.phone = "Enter a 10-digit phone number.";
    if (!form.reason.trim()) errs.reason = "Tell us the reason for your visit.";
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError("");
    setConfirmation(null);
    if (!validate()) return;

    setSubmitting(true);
    try {
      await createAppointment({
        dentistId,
        date,
        slot: selectedSlot,
        patientName: form.patientName.trim(),
        phone: form.phone,
        reason: form.reason.trim(),
      });
      const dentist = dentists.find((d) => d._id === dentistId);
      setConfirmation({
        dentist: dentist?.name || "your dentist",
        date,
        slot: selectedSlot,
        patientName: form.patientName.trim(),
      });
      setForm(emptyForm);
      setSelectedSlot("");
      await loadSlots(); // refresh so the booked slot disappears
    } catch (err) {
      if (err.status === 409) {
        setFormError("That slot was just booked by someone else. Please pick another time.");
        setSelectedSlot("");
        await loadSlots();
      } else if (err.status === 400) {
        setFormError(err.message);
      } else {
        setFormError(err.message || "Server error. Please try again in a moment.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const inputCls = (name) =>
    `w-full rounded-lg border px-3 py-2 text-slate-800 outline-none transition focus:ring-2 focus:ring-teal-500 ${
      fieldErrors[name] ? "border-red-400" : "border-slate-300"
    }`;

  const slots = availability?.slots || [];
  const noSlotsMessage =
    availability?.message ||
    (availability && !availability.isWorkingDay
      ? "This dentist does not work on the selected day."
      : "No slots are available for this date. Try another day or dentist.");

  return (
    <section className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-3xl font-semibold text-blue-900">Book a dental appointment</h1>
      <p className="mt-1 text-slate-600">
        Clinic hours: 10:00 AM – 1:00 PM and 4:00 PM – 7:00 PM. Appointments are 30 minutes.
      </p>

      {confirmation && (
        <div role="status" className="mt-6 rounded-xl border border-teal-300 bg-teal-50 p-4 text-teal-900">
          <p className="font-semibold">Appointment confirmed</p>
          <p className="mt-1">
            {confirmation.patientName}, you are booked with {confirmation.dentist} on{" "}
            {formatDate(confirmation.date)} at {formatSlot(confirmation.slot)}.
          </p>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-6">
        {/* Step 1: dentist + date */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="dentist" className="mb-1 block text-sm font-medium text-slate-700">
              Dentist
            </label>
            <select
              id="dentist"
              value={dentistId}
              onChange={(e) => {
                setDentistId(e.target.value);
                setFieldErrors((x) => ({ ...x, dentist: "" }));
                setConfirmation(null);
              }}
              disabled={dentistsLoading}
              className={inputCls("dentist")}
            >
              <option value="">{dentistsLoading ? "Loading dentists…" : "Select a dentist"}</option>
              {dentists.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                  {d.specialization ? ` – ${d.specialization}` : ""}
                </option>
              ))}
            </select>
            {dentistsError && <p className="mt-1 text-sm text-red-600">{dentistsError}</p>}
            {fieldErrors.dentist && <p className="mt-1 text-sm text-red-600">{fieldErrors.dentist}</p>}
          </div>

          <div>
            <label htmlFor="date" className="mb-1 block text-sm font-medium text-slate-700">
              Date
            </label>
            <input
              id="date"
              type="date"
              min={today}
              max={maxDate}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setFieldErrors((x) => ({ ...x, date: "" }));
                setConfirmation(null);
              }}
              className={inputCls("date")}
            />
            {date && !dateInRange && (
              <p className="mt-1 text-sm text-red-600">
                Bookings are open from today up to {formatDate(maxDate)}.
              </p>
            )}
            {fieldErrors.date && dateInRange && (
              <p className="mt-1 text-sm text-red-600">{fieldErrors.date}</p>
            )}
          </div>
        </div>

        {/* Step 2: slots */}
        <div>
          <h2 className="mb-2 text-sm font-medium text-slate-700">Available time slots</h2>

          {!dentistId || !date ? (
            <p className="rounded-lg bg-slate-50 p-4 text-slate-500">
              Choose a dentist and date to see available times.
            </p>
          ) : !dateInRange ? null : slotsLoading ? (
            <p className="rounded-lg bg-slate-50 p-4 text-slate-500" role="status">
              Loading available slots…
            </p>
          ) : slotsError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
              <p>{slotsError}</p>
              <button type="button" onClick={loadSlots} className="mt-2 font-medium underline">
                Try again
              </button>
            </div>
          ) : slots.length === 0 ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-800">
              {noSlotsMessage}
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {slots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => {
                    setSelectedSlot(slot);
                    setFieldErrors((x) => ({ ...x, slot: "" }));
                  }}
                  aria-pressed={selectedSlot === slot}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-teal-500 ${
                    selectedSlot === slot
                      ? "border-teal-600 bg-teal-600 text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:border-teal-500"
                  }`}
                >
                  {formatSlot(slot)}
                </button>
              ))}
            </div>
          )}
          {fieldErrors.slot && <p className="mt-1 text-sm text-red-600">{fieldErrors.slot}</p>}
        </div>

        {/* Step 3: patient details */}
        <div className="space-y-4">
          <div>
            <label htmlFor="patientName" className="mb-1 block text-sm font-medium text-slate-700">
              Full name
            </label>
            <input
              id="patientName"
              name="patientName"
              value={form.patientName}
              onChange={handleChange}
              autoComplete="name"
              className={inputCls("patientName")}
            />
            {fieldErrors.patientName && (
              <p className="mt-1 text-sm text-red-600">{fieldErrors.patientName}</p>
            )}
          </div>

          <div>
            <label htmlFor="phone" className="mb-1 block text-sm font-medium text-slate-700">
              Phone number
            </label>
            <input
              id="phone"
              name="phone"
              inputMode="numeric"
              maxLength={10}
              value={form.phone}
              onChange={handleChange}
              autoComplete="tel"
              placeholder="10-digit mobile number"
              className={inputCls("phone")}
            />
            {fieldErrors.phone && <p className="mt-1 text-sm text-red-600">{fieldErrors.phone}</p>}
          </div>

          <div>
            <label htmlFor="reason" className="mb-1 block text-sm font-medium text-slate-700">
              Reason for visit
            </label>
            <textarea
              id="reason"
              name="reason"
              rows={3}
              value={form.reason}
              onChange={handleChange}
              placeholder="For example: tooth pain, cleaning, check-up"
              className={inputCls("reason")}
            />
            {fieldErrors.reason && <p className="mt-1 text-sm text-red-600">{fieldErrors.reason}</p>}
          </div>
        </div>

        {formError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">
            {formError}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-blue-700 px-4 py-3 font-semibold text-white transition hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? "Booking…" : "Book appointment"}
        </button>
      </form>
    </section>
  );
}
