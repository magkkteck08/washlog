'use client';

import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Car, CheckCircle2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { softDeleteCarWashEntry, updateCarWashEntry } from '@/lib/record-actions';
import { ClientReady } from '@/components/ClientReady';
import {
  allocateByFixedAmounts,
  allocateByPercentage,
  type ComputedAllocation,
} from '@/lib/allocation';
import { getLagosDateKey, getLagosTimeKey } from '@/lib/dates';
import { db } from '@/lib/db';
import { generateId } from '@/lib/ids';
import { formatNaira, nairaToKobo } from '@/lib/money';
import type { Allocation, AllocationTemplate, CarWash } from '@/lib/types';
import { DEFAULT_ACCOUNT_IDS, DEFAULT_TEMPLATE_IDS, recordCarWash } from '@/lib/washlog-service';

const QUICK_VEHICLES = ['Toyota', 'Lexus', 'Honda', 'Mercedes', 'Hyundai', 'SUV', 'Bike', 'Rug'];
const QUICK_SERVICES = ['Regular wash', 'Full wash', 'Interior', 'Engine wash', 'Rug wash', 'Bike wash'];

type SplitMode = 'template' | 'custom_pct' | 'custom_fixed';

function WorkLogPageContent() {
  const [vehicle, setVehicle] = useState('Toyota');
  const [vehicleModel, setVehicleModel] = useState('');
  const [registration, setRegistration] = useState('');
  const [serviceType, setServiceType] = useState('Regular wash');
  const [amountInput, setAmountInput] = useState('3000');
  const [receivingAccountId, setReceivingAccountId] = useState<string>(DEFAULT_ACCOUNT_IDS.cash);
  const [effectiveDate, setEffectiveDate] = useState(() => getLagosDateKey());
  const [effectiveTime, setEffectiveTime] = useState(() => getLagosTimeKey());
  const [customer, setCustomer] = useState('');
  const [notes, setNotes] = useState('');
  const [showOptional, setShowOptional] = useState(false);

  const [splitMode, setSplitMode] = useState<SplitMode>('template');
  const [templateId, setTemplateId] = useState<string>(DEFAULT_TEMPLATE_IDS.shared);

  const [pctPersonal, setPctPersonal] = useState('20');
  const [pctColleague, setPctColleague] = useState('20');
  const [pctBusiness, setPctBusiness] = useState('60');
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');

  const [fixPersonal, setFixPersonal] = useState('600');
  const [fixColleague, setFixColleague] = useState('600');
  const [fixBusiness, setFixBusiness] = useState('1800');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const [editingWashId, setEditingWashId] = useState<string | null>(null);
  const [editVehicle, setEditVehicle] = useState('');
  const [editModel, setEditModel] = useState('');
  const [editService, setEditService] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [confirmDeleteWashId, setConfirmDeleteWashId] = useState<string | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyNotice, setHistoryNotice] = useState<string | null>(null);
  const [orphanWashId, setOrphanWashId] = useState<string | null>(null);

  const data = useLiveQuery(async () => {
    const [accounts, templates, carWashes, allocations] = await Promise.all([
      db.accounts.toArray(),
      db.allocation_templates.toArray(),
      db.car_washes.toArray(),
      db.allocations.toArray(),
    ]);
    return {
      accounts: accounts.filter((a) => !a.isDeleted && a.isActive && a.type !== 'savings'),
      templates: templates.filter((t) => !t.isDeleted && t.isActive),
      carWashes: carWashes
        .filter((cw) => !cw.isDeleted)
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
      allocations: allocations.filter((a) => !a.isDeleted),
    };
  }, []);

  const totalAmountKobo = useMemo(() => {
    const naira = Number(amountInput);
    if (!Number.isFinite(naira) || naira <= 0) return 0;
    return nairaToKobo(naira);
  }, [amountInput]);

  const activeTemplate = useMemo<AllocationTemplate | undefined>(
    () => data?.templates.find((t) => t.id === templateId) ?? data?.templates[0],
    [data, templateId],
  );

  const preview = useMemo<{ items: ComputedAllocation[]; error: string | null }>(() => {
    if (totalAmountKobo <= 0) {
      return { items: [], error: 'Enter a valid payment amount greater than \u20A60.' };
    }
    try {
      if (splitMode === 'template') {
        if (!activeTemplate) return { items: [], error: 'Select an allocation template.' };
        return {
          items: allocateByPercentage(totalAmountKobo, activeTemplate.splits),
          error: null,
        };
      }
      if (splitMode === 'custom_pct') {
        const p = Number(pctPersonal);
        const c = Number(pctColleague);
        const b = Number(pctBusiness);
        if (![p, c, b].every((v) => Number.isFinite(v) && v >= 0)) {
          return { items: [], error: 'Percentages must be valid non-negative numbers.' };
        }
        return {
          items: allocateByPercentage(totalAmountKobo, [
            { role: 'personal', label: 'Personal', percentage: p },
            { role: 'colleague', label: 'Colleague', percentage: c },
            { role: 'business', label: 'Business', percentage: b },
          ]),
          error: null,
        };
      }
      const pN = Number(fixPersonal);
      const cN = Number(fixColleague);
      const bN = Number(fixBusiness);
      if (![pN, cN, bN].every((v) => Number.isFinite(v) && v >= 0)) {
        return { items: [], error: 'Fixed amounts must be valid non-negative numbers.' };
      }
      return {
        items: allocateByFixedAmounts(totalAmountKobo, [
          { role: 'personal', label: 'Personal', amountKobo: nairaToKobo(pN) },
          { role: 'colleague', label: 'Colleague', amountKobo: nairaToKobo(cN) },
          { role: 'business', label: 'Business', amountKobo: nairaToKobo(bN) },
        ]),
        error: null,
      };
    } catch (err: unknown) {
      return {
        items: [],
        error: err instanceof Error ? err.message : 'Invalid allocation.',
      };
    }
  }, [
    totalAmountKobo,
    splitMode,
    activeTemplate,
    pctPersonal,
    pctColleague,
    pctBusiness,
    fixPersonal,
    fixColleague,
    fixBusiness,
  ]);

  const allocationsByWash = useMemo(() => {
    const map = new Map<string, Allocation[]>();
    if (!data) return map;
    for (const alloc of data.allocations) {
      const list = map.get(alloc.carWashId) ?? [];
      list.push(alloc);
      map.set(alloc.carWashId, list);
    }
    return map;
  }, [data]);

  function startEditWash(cw: CarWash) {
    setHistoryError(null);
    setHistoryNotice(null);
    setConfirmDeleteWashId(null);
    setOrphanWashId(null);
    setEditingWashId(cw.id);
    setEditVehicle(cw.vehicle);
    setEditModel(cw.vehicleModel ?? '');
    setEditService(cw.serviceType);
    setEditAmount((cw.totalAmountKobo / 100).toString());
    setEditDate(cw.effectiveDate);
    setEditTime(cw.effectiveTime);
    setEditNotes(cw.notes ?? '');
  }

  async function saveEditWash(cw: CarWash) {
    setHistoryError(null);
    setHistoryNotice(null);
    const naira = Number(editAmount);
    if (!Number.isFinite(naira) || naira <= 0) {
      setHistoryError('Enter a valid wash amount greater than \u20A60.');
      return;
    }
    setHistoryBusy(true);
    try {
      await updateCarWashEntry({
        carWashId: cw.id,
        vehicle: editVehicle,
        vehicleModel: editModel,
        registration: cw.registration,
        serviceType: editService,
        totalAmountKobo: nairaToKobo(naira),
        customer: cw.customer,
        notes: editNotes,
        effectiveDate: editDate,
        effectiveTime: editTime,
      });
      setEditingWashId(null);
      setHistoryNotice('Car wash updated. Dashboard, Money, Calendar, and Reports updated.');
    } catch (err: unknown) {
      setHistoryError(err instanceof Error ? err.message : 'Could not update car wash.');
    } finally {
      setHistoryBusy(false);
    }
  }

  async function confirmDeleteWash(carWashId: string, allowMissingLinkedTx = false) {
    setHistoryError(null);
    setHistoryNotice(null);
    setHistoryBusy(true);
    try {
      const res = await softDeleteCarWashEntry(carWashId, { allowMissingLinkedTx });
      setConfirmDeleteWashId(null);
      setOrphanWashId(null);
      setHistoryNotice(
        res.removedLinkedTx
          ? 'Car wash deleted along with its splits and linked income. Dashboard and Reports updated.'
          : 'Car wash and split rows removed. No active linked income row was found.',
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not delete car wash.';
      setHistoryError(msg);
      if (msg.includes('Could not locate the linked')) {
        setOrphanWashId(carWashId);
      }
    } finally {
      setHistoryBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSavedMessage(null);

    if (!vehicle.trim()) {
      setFormError('Enter the vehicle make (e.g., Toyota, Lexus, Honda).');
      return;
    }
    if (!serviceType.trim()) {
      setFormError('Enter the service type.');
      return;
    }
    if (preview.error || totalAmountKobo <= 0) {
      setFormError(preview.error ?? 'Check your payment and allocation split.');
      return;
    }
    if (splitMode === 'custom_pct' && saveAsTemplate && !newTemplateName.trim()) {
      setFormError('Enter a name to save your reusable allocation template.');
      return;
    }

    setSaving(true);
    try {
      const parsedOccurred = new Date(`${effectiveDate}T${effectiveTime}:00+01:00`);
      const occurredAt = Number.isFinite(parsedOccurred.getTime())
        ? parsedOccurred.toISOString()
        : new Date().toISOString();

      let usedTemplateId = splitMode === 'template' ? activeTemplate?.id : undefined;

      if (splitMode === 'custom_pct' && saveAsTemplate) {
        const now = new Date().toISOString();
        const tpl: AllocationTemplate = {
          id: generateId(),
          name: newTemplateName.trim(),
          mode: 'percentage',
          splits: [
            { role: 'personal', label: 'Personal', percentage: Number(pctPersonal) },
            { role: 'colleague', label: 'Colleague', percentage: Number(pctColleague) },
            { role: 'business', label: 'Business', percentage: Number(pctBusiness) },
          ],
          isDefault: false,
          isActive: true,
          syncStatus: 'pending',
          version: 1,
          isDeleted: false,
          createdAt: now,
          updatedAt: now,
        };
        await db.allocation_templates.add(tpl);
        usedTemplateId = tpl.id;
        setNewTemplateName('');
        setSaveAsTemplate(false);
      }

      const result = await recordCarWash(db, {
        vehicle,
        vehicleModel: vehicleModel || undefined,
        registration: registration || undefined,
        serviceType,
        totalAmountKobo,
        receivingAccountId,
        templateId: splitMode === 'template' ? usedTemplateId : undefined,
        customPercentageSplits:
          splitMode === 'custom_pct'
            ? [
                { role: 'personal', label: 'Personal', percentage: Number(pctPersonal) },
                { role: 'colleague', label: 'Colleague', percentage: Number(pctColleague) },
                { role: 'business', label: 'Business', percentage: Number(pctBusiness) },
              ]
            : undefined,
        customFixedSplits:
          splitMode === 'custom_fixed'
            ? [
                { role: 'personal', label: 'Personal', amountKobo: nairaToKobo(Number(fixPersonal)) },
                { role: 'colleague', label: 'Colleague', amountKobo: nairaToKobo(Number(fixColleague)) },
                { role: 'business', label: 'Business', amountKobo: nairaToKobo(Number(fixBusiness)) },
              ]
            : undefined,
        customer: customer || undefined,
        notes: notes || undefined,
        effectiveDate,
        effectiveTime,
        occurredAt,
      });

      const personalEarned = result.personalTransaction?.amountKobo ?? 0;
      setSavedMessage(
        `Saved ${result.carWash.vehicle} (${formatNaira(totalAmountKobo)} total \u00B7 ${formatNaira(personalEarned)} personal).`,
      );
      setVehicleModel('');
      setRegistration('');
      setCustomer('');
      setNotes('');
      setEffectiveTime(getLagosTimeKey());
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not save car wash.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Car className="w-5 h-5 text-emerald-700" />
        <h1 className="text-lg font-bold text-slate-900">WorkLog</h1>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 space-y-4"
      >
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700">Vehicle</label>
          <div className="flex overflow-x-auto no-scrollbar gap-1.5 pb-0.5">
            {QUICK_VEHICLES.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setVehicle(item)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  vehicle === item
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={vehicle}
            onChange={(e) => setVehicle(e.target.value)}
            placeholder="e.g., Toyota, Lexus, Honda"
            className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
          />
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700">Service type</label>
          <div className="flex overflow-x-auto no-scrollbar gap-1.5 pb-0.5">
            {QUICK_SERVICES.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setServiceType(item)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  serviceType === item
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={serviceType}
            onChange={(e) => setServiceType(e.target.value)}
            placeholder="Regular wash, full wash, etc."
            className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
          />
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-slate-700">
            Amount paid ({'\u20A6'})
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="mt-1 w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-900 tabular-nums"
            />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Received in
            <select
              value={receivingAccountId}
              onChange={(e) => setReceivingAccountId(e.target.value)}
              className="mt-1 w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 bg-white"
            >
              {(data?.accounts ?? []).map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-slate-700">
            Date
            <input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="mt-1 w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Time (Lagos)
            <input
              type="time"
              value={effectiveTime}
              onChange={(e) => setEffectiveTime(e.target.value)}
              className="mt-1 w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
            />
          </label>
        </div>

        <div className="space-y-3 rounded-xl bg-slate-50 border border-slate-200/80 p-3">
          <p className="text-xs font-bold text-slate-800">Earnings allocation</p>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'template', label: 'Template' },
                { id: 'custom_pct', label: 'Custom %' },
                { id: 'custom_fixed', label: 'Custom \u20A6' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSplitMode(opt.id)}
                className={`rounded-xl py-2 text-xs font-semibold transition-colors ${
                  splitMode === opt.id
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'bg-white text-slate-700 border border-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {splitMode === 'template' && (
            <div className="space-y-1.5">
              {(data?.templates ?? []).map((tpl) => {
                const selected = activeTemplate?.id === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setTemplateId(tpl.id)}
                    className={`w-full rounded-xl border px-3 py-2.5 text-left text-xs transition-colors ${
                      selected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-semibold'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <p>{tpl.name}</p>
                    <p className="text-[11px] font-normal opacity-80">
                      {tpl.splits.map((s) => `${s.label} ${s.percentage}%`).join(' \u00B7 ')}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {splitMode === 'custom_pct' && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2">
                <label className="text-[11px] text-slate-600">
                  Personal %
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max="100"
                    step="any"
                    value={pctPersonal}
                    onChange={(e) => setPctPersonal(e.target.value)}
                    className="mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 tabular-nums"
                  />
                </label>
                <label className="text-[11px] text-slate-600">
                  Colleague %
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max="100"
                    step="any"
                    value={pctColleague}
                    onChange={(e) => setPctColleague(e.target.value)}
                    className="mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 tabular-nums"
                  />
                </label>
                <label className="text-[11px] text-slate-600">
                  Business %
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max="100"
                    step="any"
                    value={pctBusiness}
                    onChange={(e) => setPctBusiness(e.target.value)}
                    className="mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 tabular-nums"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={saveAsTemplate}
                  onChange={(e) => setSaveAsTemplate(e.target.checked)}
                />
                Save as reusable template
              </label>
              {saveAsTemplate && (
                <input
                  type="text"
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  placeholder="Template name (e.g., Weekend 30/10/60)"
                  className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              )}
            </div>
          )}

          {splitMode === 'custom_fixed' && (
            <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2">
              <label className="text-[11px] text-slate-600">
                Personal ({'\u20A6'})
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={fixPersonal}
                  onChange={(e) => setFixPersonal(e.target.value)}
                  className="mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 tabular-nums"
                />
              </label>
              <label className="text-[11px] text-slate-600">
                Colleague ({'\u20A6'})
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={fixColleague}
                  onChange={(e) => setFixColleague(e.target.value)}
                  className="mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 tabular-nums"
                />
              </label>
              <label className="text-[11px] text-slate-600">
                Business ({'\u20A6'})
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={fixBusiness}
                  onChange={(e) => setFixBusiness(e.target.value)}
                  className="mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 tabular-nums"
                />
              </label>
            </div>
          )}

          {preview.error ? (
            <p className="text-xs font-medium text-rose-700">{preview.error}</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200">
              {preview.items.map((item) => (
                <div
                  key={item.role}
                  className={`rounded-xl p-2 text-center min-w-0 ${
                    item.role === 'personal'
                      ? 'bg-emerald-100 text-emerald-900'
                      : 'bg-white text-slate-800 border border-slate-100'
                  }`}
                >
                  <p className="text-[10px] font-medium truncate">
                    {item.label} ({item.percentageSnapshot}%)
                  </p>
                  <p className="text-xs font-bold tabular-nums truncate">
                    {formatNaira(item.amountKobo)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowOptional((prev) => !prev)}
          className="text-xs font-semibold text-emerald-700"
        >
          {showOptional
            ? 'Hide optional details'
            : '+ Add optional details (model, plate, customer, notes)'}
        </button>

        {showOptional && (
          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={vehicleModel}
              onChange={(e) => setVehicleModel(e.target.value)}
              placeholder="Model (e.g., Camry)"
              className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
            <input
              type="text"
              value={registration}
              onChange={(e) => setRegistration(e.target.value)}
              placeholder="Plate number"
              className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
            <input
              type="text"
              value={customer}
              onChange={(e) => setCustomer(e.target.value)}
              placeholder="Customer name"
              className="min-[360px]:col-span-2 w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes"
              className="min-[360px]:col-span-2 w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>
        )}

        {formError && (
          <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-800">
            {formError}
          </p>
        )}
        {savedMessage && (
          <p className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {savedMessage}
          </p>
        )}

        <button
          type="submit"
          disabled={saving || Boolean(preview.error)}
          className="w-full rounded-xl bg-emerald-700 py-3 text-sm font-bold text-white shadow-sm flex items-center justify-center gap-1.5 active:scale-[0.99] transition disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save car wash'}
        </button>
      </form>

      <section className="space-y-2">
        <h2 className="text-sm font-bold text-slate-900">
          Recorded washes ({data?.carWashes.length ?? 0})
        </h2>
        {historyError && (
          <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
            {historyError}
          </p>
        )}
        {historyNotice && (
          <p className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
            {historyNotice}
          </p>
        )}

        {(data?.carWashes.length ?? 0) === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
            No car washes recorded yet. Save your first wash above.
          </div>
        ) : (
          <div className="space-y-2">
            {(data?.carWashes ?? []).map((cw) => {
              const items = allocationsByWash.get(cw.id) ?? [];
              return (
                <div
                  key={cw.id}
                  className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {cw.vehicle}
                        {cw.vehicleModel ? ` ${cw.vehicleModel}` : ''}
                      </p>
                      <p className="text-xs text-slate-500">
                        {cw.serviceType} &middot; {cw.templateNameSnapshot} &middot;{' '}
                        {cw.effectiveDate} {cw.effectiveTime}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] text-slate-500">Customer paid</p>
                      <p className="text-sm font-bold text-slate-900 tabular-nums">
                        {formatNaira(cw.totalAmountKobo)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {items.map((a) => (
                      <span
                        key={a.id}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${
                          a.role === 'personal'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {a.label}: {formatNaira(a.amountKobo)} ({a.percentageSnapshot}%)
                      </span>
                    ))}
                  </div>
                  {cw.notes && <p className="text-xs text-slate-600">{cw.notes}</p>}
                  {editingWashId === cw.id ? (
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-slate-900">Edit wash (keeps % split)</p>
                        <button
                          type="button"
                          onClick={() => setEditingWashId(null)}
                          className="text-slate-500 p-1"
                          aria-label="Cancel wash edit"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editVehicle}
                          onChange={(e) => setEditVehicle(e.target.value)}
                          placeholder="Vehicle"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                        />
                        <input
                          type="text"
                          value={editModel}
                          onChange={(e) => setEditModel(e.target.value)}
                          placeholder="Model"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                        />
                        <input
                          type="text"
                          value={editService}
                          onChange={(e) => setEditService(e.target.value)}
                          placeholder="Service type"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                        />
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                          placeholder="Amount (NGN)"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900 tabular-nums"
                        />
                        <input
                          type="date"
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                        />
                        <input
                          type="time"
                          value={editTime}
                          onChange={(e) => setEditTime(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                        />
                      </div>
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Notes"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={historyBusy}
                          onClick={() => saveEditWash(cw)}
                          className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                        >
                          {historyBusy ? 'Saving...' : 'Save changes'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingWashId(null)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : confirmDeleteWashId === cw.id ? (
                    <div className="rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-2 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-rose-900">
                          {orphanWashId === cw.id
                            ? 'No linked income row found. Delete wash and splits only?'
                            : 'Delete wash, splits & income?'}
                        </span>
                        <div className="flex gap-1.5 shrink-0">
                          {orphanWashId === cw.id ? (
                            <button
                              type="button"
                              disabled={historyBusy}
                              onClick={() => confirmDeleteWash(cw.id, true)}
                              className="rounded-md bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white"
                            >
                              Delete wash only
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={historyBusy}
                              onClick={() => confirmDeleteWash(cw.id, false)}
                              className="rounded-md bg-rose-700 px-2.5 py-1 text-[11px] font-bold text-white"
                            >
                              Confirm
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteWashId(null);
                              setOrphanWashId(null);
                            }}
                            className="rounded-md border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => startEditWash(cw)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingWashId(null);
                          setConfirmDeleteWashId(cw.id);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default function WorkLogPage() {
  return (
    <ClientReady
      fallback={
        <div className="py-10 text-center text-sm text-slate-500">Loading WorkLog...</div>
      }
    >
      <WorkLogPageContent />
    </ClientReady>
  );
}