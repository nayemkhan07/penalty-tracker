
'use client';

import { useState, useEffect } from 'react';
import {
    collection,
    addDoc,
    updateDoc,
    deleteDoc,
    doc,
    onSnapshot,
    writeBatch,
} from 'firebase/firestore';

import { db } from '@/Lib/firebase';
import { useAuth } from '@/Context/AuthContext';

const penaltyRate = 50;

const emptyForm = {
    date: '',
    member: '',
    memberId: '',
    reason: '',
    goalCount: '',
};

function formatTaka(amount) {
    return `৳${Number(amount || 0).toLocaleString('en-BD')}`;
}

// Format a Date using the user's local timezone.
function formatLocalDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
}

function normalizeEntry(document) {
    const data = document.data();
    const amount = Number(data.amount || 0);

    const paidAmount =
        data.paidAmount !== undefined
            ? Number(data.paidAmount || 0)
            : data.status?.toLowerCase() === 'paid'
                ? amount
                : 0;

    const dueAmount =
        data.dueAmount !== undefined
            ? Number(data.dueAmount || 0)
            : Math.max(0, amount - paidAmount);

    let status = 'Pending';

    if (dueAmount <= 0 && amount > 0) {
        status = 'Paid';
    } else if (paidAmount > 0) {
        status = 'Partial';
    }

    return {
        id: document.id,
        ...data,
        amount,
        paidAmount,
        dueAmount,
        status,
        paymentDate: data.paymentDate || '',
        payments: Array.isArray(data.payments) ? data.payments : [],
    };
}

export default function PenaltyEntries() {
    const [entries, setEntries] = useState([]);
    const [members, setMembers] = useState([]);
    const [form, setForm] = useState({ ...emptyForm });

    // Filter States
    const [selectedMember, setSelectedMember] = useState('all');
    const [selectedMonth, setSelectedMonth] = useState('all');
    const [selectedDateFilter, setSelectedDateFilter] = useState('all');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');

    // Normal Add/Edit/Copy Modal
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [isCopying, setIsCopying] = useState(false);

    // Bulk Penalty States
    const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
    const [isBulkSaving, setIsBulkSaving] = useState(false);
    const [bulkDate, setBulkDate] = useState('');
    const [bulkRows, setBulkRows] = useState([]);
    const [bulkError, setBulkError] = useState('');

    const [isLoaded, setIsLoaded] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    // Delete Confirmation States
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [deletingEntry, setDeletingEntry] = useState(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState('');

    const [fetchError, setFetchError] = useState('');
    const [saveError, setSaveError] = useState('');

    const { user, loading: authLoading } = useAuth();
    const canWrite = !authLoading && !!user;

    // Fetch penalty entries from Firestore.
    useEffect(() => {
        const entriesRef = collection(db, 'penaltyEntries');

        const unsubscribe = onSnapshot(
            entriesRef,
            (querySnapshot) => {
                const savedEntries = querySnapshot.docs.map(normalizeEntry);

                savedEntries.sort((a, b) =>
                    (b.date || '').localeCompare(a.date || '')
                );

                setEntries(savedEntries);
                setFetchError('');
                setIsLoaded(true);
            },
            (error) => {
                console.error('Firestore Read Error:', error);

                setFetchError(
                    error.code
                        ? `${error.code}: ${error.message}`
                        : error.message
                );

                setIsLoaded(true);
            }
        );

        return () => unsubscribe();
    }, []);

    // Fetch employees dynamically from Firestore.
    useEffect(() => {
        const membersRef = collection(db, 'members');

        const unsubscribe = onSnapshot(
            membersRef,
            (snapshot) => {
                const membersData = snapshot.docs.map((document) => ({
                    memberId: document.id,
                    ...document.data(),
                }));

                membersData.sort((a, b) =>
                    (a.name || '').localeCompare(b.name || '')
                );

                setMembers(membersData);
            },
            (error) => {
                console.error('Employee Fetch Error:', error);
                setFetchError('Unable to load employees from Firestore.');
            }
        );

        return () => unsubscribe();
    }, []);

    // Only active employees are available for new entries.
    const activeMembers = members.filter(
        (member) => !member.status || member.status === 'active'
    );

    // Find employee using memberId first, then name.
    function findMemberForEntry(entry) {
        if (entry.memberId) {
            const matchedById = members.find(
                (member) => member.memberId === entry.memberId
            );

            if (matchedById) return matchedById;
        }

        return members.find(
            (member) =>
                (member.name || '').trim().toLowerCase() ===
                (entry.member || '').trim().toLowerCase()
        );
    }

    // Get unique members from entries.
    const availableMembers = [
        ...new Set(
            entries
                .map((entry) => String(entry.member || '').trim())
                .filter(Boolean)
        ),
    ].sort((a, b) => a.localeCompare(b));

    // Get available months.
    const availableMonths = [
        ...new Set(
            entries
                .map((entry) => String(entry.date || '').slice(0, 7))
                .filter((month) => /^\d{4}-\d{2}$/.test(month))
        ),
    ].sort((a, b) => b.localeCompare(a));

    // Calculate today's date and current week's Monday-Sunday range on client mount.
    const [dateRangeStrings, setDateRangeStrings] = useState({
        todayString: '',
        weekStartString: '',
        weekEndString: '',
    });

    useEffect(() => {
        const timer = setTimeout(() => {
            const today = new Date();
            const todayStr = formatLocalDate(today);

            const weekStart = new Date(today);
            const dayFromMonday = (weekStart.getDay() + 6) % 7;
            weekStart.setDate(weekStart.getDate() - dayFromMonday);

            const weekEnd = new Date(weekStart);
            weekEnd.setDate(weekEnd.getDate() + 6);

            setDateRangeStrings({
                todayString: todayStr,
                weekStartString: formatLocalDate(weekStart),
                weekEndString: formatLocalDate(weekEnd),
            });
        }, 0);

        return () => clearTimeout(timer);
    }, []);

    const { todayString, weekStartString, weekEndString } = dateRangeStrings;

    const isDateRangeInvalid =
        selectedDateFilter === 'custom' &&
        startDate &&
        endDate &&
        startDate > endDate;

    // Apply Member, Month, and Date filters together.
    const filteredEntries = entries.filter((entry) => {
        const matchesMember =
            selectedMember === 'all' ||
            entry.member === selectedMember;

        const entryMonth = String(entry.date || '').slice(0, 7);

        const matchesMonth =
            selectedMonth === 'all' ||
            entryMonth === selectedMonth;

        let matchesDate = true;

        if (selectedDateFilter === 'today') {
            matchesDate = entry.date === todayString;
        } else if (selectedDateFilter === 'week') {
            matchesDate =
                entry.date >= weekStartString &&
                entry.date <= weekEndString;
        } else if (selectedDateFilter === 'custom') {
            if (startDate) {
                matchesDate = matchesDate && entry.date >= startDate;
            }

            if (endDate) {
                matchesDate = matchesDate && entry.date <= endDate;
            }
        }

        return (
            matchesMember &&
            matchesMonth &&
            matchesDate &&
            !isDateRangeInvalid
        );
    });

    const hasActiveFilters =
        selectedMember !== 'all' ||
        selectedMonth !== 'all' ||
        selectedDateFilter !== 'all';

    const amount = Number(form.goalCount || 0) * penaltyRate;

    // Bulk total calculation.
    const bulkTotalAmount = bulkRows.reduce(
        (total, row) =>
            total + Number(row.goalCount || 0) * penaltyRate,
        0
    );

    function handleChange(event) {
        const { name, value } = event.target;

        if (name === 'memberId') {
            const selectedEmployee = members.find(
                (member) => member.memberId === value
            );

            setForm((oldForm) => ({
                ...oldForm,
                memberId: value,
                member: selectedEmployee?.name || '',
            }));

            return;
        }

        setForm((oldForm) => ({
            ...oldForm,
            [name]: value,
        }));
    }

    // Open Add Entry modal.
    function openAddModal() {
        if (!canWrite) return;

        setForm({ ...emptyForm });
        setEditingId(null);
        setIsCopying(false);
        setSaveError('');
        setIsModalOpen(true);
    }

    // Open Edit Entry modal.
    function openEditModal(entry) {
        if (!canWrite) return;

        const matchedMember = findMemberForEntry(entry);

        setForm({
            date: entry.date || '',
            member: entry.member || '',
            memberId: matchedMember?.memberId || entry.memberId || '',
            reason: entry.reason || '',
            goalCount: String(entry.goalCount ?? ''),
        });

        setEditingId(entry.id);
        setIsCopying(false);
        setSaveError('');
        setIsModalOpen(true);
    }

    // Copy previous penalty.
    function openCopyModal(entry) {
        if (!canWrite) return;

        const matchedMember = findMemberForEntry(entry);

        const selectedEmployee = activeMembers.find(
            (member) => member.memberId === matchedMember?.memberId
        );

        setIsCopying(true);
        setEditingId(null);

        setForm({
            date: '',
            member: selectedEmployee?.name || '',
            memberId: selectedEmployee?.memberId || '',
            reason: entry.reason || '',
            goalCount: String(entry.goalCount ?? ''),
        });

        setSaveError('');
        setIsModalOpen(true);
    }

    function closeModal() {
        if (isSaving) return;

        setIsModalOpen(false);
        setForm({ ...emptyForm });
        setEditingId(null);
        setIsCopying(false);
        setSaveError('');
    }

    // Open Delete Confirmation Modal.
    function openDeleteModal(entry) {
        if (!canWrite || entry.status !== 'Pending') return;

        setDeletingEntry(entry);
        setDeleteError('');
        setIsDeleteModalOpen(true);
    }

    // Close Delete Confirmation Modal.
    function closeDeleteModal() {
        if (isDeleting) return;

        setIsDeleteModalOpen(false);
        setDeletingEntry(null);
        setDeleteError('');
    }

    // Delete only Pending entries.
    async function handleDeleteEntry() {
        if (!canWrite || !deletingEntry || isDeleting) return;

        if (deletingEntry.status !== 'Pending') {
            setDeleteError('Only pending entries can be deleted.');
            return;
        }

        try {
            setIsDeleting(true);
            setDeleteError('');

            await deleteDoc(
                doc(db, 'penaltyEntries', deletingEntry.id)
            );

            setIsDeleteModalOpen(false);
            setDeletingEntry(null);

        } catch (error) {
            console.error('Delete Entry Error:', error);

            setDeleteError(
                error.code
                    ? `${error.code}: ${error.message}`
                    : error.message
            );
        } finally {
            setIsDeleting(false);
        }
    }

    // Add or update a normal entry.
    async function handleSubmit(event) {
        event.preventDefault();

        if (!canWrite || isSaving) return;

        const penaltyCount = Number(form.goalCount);

        if (
            !Number.isFinite(penaltyCount) ||
            penaltyCount <= 0 ||
            Math.round(penaltyCount * 4) !== penaltyCount * 4
        ) {
            setSaveError(
                'Please enter a valid penalty count in multiples of 0.25.'
            );
            return;
        }

        if (!form.date || !form.member || !form.reason.trim()) {
            setSaveError('Please complete all required fields.');
            return;
        }

        const newAmount = penaltyCount * penaltyRate;

        try {
            setIsSaving(true);
            setSaveError('');

            if (editingId !== null) {
                const existingEntry = entries.find(
                    (entry) => entry.id === editingId
                );

                if (!existingEntry) {
                    throw new Error('Entry not found.');
                }

                const oldPaidAmount = Number(
                    existingEntry.paidAmount || 0
                );

                if (newAmount < oldPaidAmount) {
                    setSaveError(
                        `Amount cannot be less than already paid amount ${formatTaka(oldPaidAmount)}.`
                    );
                    return;
                }

                const updatedDueAmount = newAmount - oldPaidAmount;

                let updatedStatus = 'Pending';

                if (updatedDueAmount === 0 && newAmount > 0) {
                    updatedStatus = 'Paid';
                } else if (oldPaidAmount > 0) {
                    updatedStatus = 'Partial';
                }

                const matchedMember = members.find(
                    (member) => member.memberId === form.memberId
                ) || members.find(
                    (member) =>
                        (member.name || '').trim().toLowerCase() ===
                        form.member.trim().toLowerCase()
                );

                await updateDoc(
                    doc(db, 'penaltyEntries', editingId),
                    {
                        date: form.date,
                        member: matchedMember?.name || form.member,
                        ...(matchedMember
                            ? { memberId: matchedMember.memberId }
                            : {}),
                        reason: form.reason.trim(),
                        goalCount: penaltyCount,
                        amount: newAmount,
                        paidAmount: oldPaidAmount,
                        dueAmount: updatedDueAmount,
                        status: updatedStatus,
                        paymentDate: existingEntry.paymentDate || '',
                        payments: existingEntry.payments || [],
                    }
                );

            } else {
                const selectedEmployee = activeMembers.find(
                    (member) => member.memberId === form.memberId
                );

                if (!selectedEmployee) {
                    setSaveError(
                        'Please select an active employee from the list.'
                    );
                    return;
                }

                await addDoc(
                    collection(db, 'penaltyEntries'),
                    {
                        date: form.date,
                        member: selectedEmployee.name,
                        memberId: selectedEmployee.memberId,
                        reason: form.reason.trim(),
                        goalCount: penaltyCount,
                        amount: newAmount,
                        paidAmount: 0,
                        dueAmount: newAmount,
                        status: 'Pending',
                        paymentDate: '',
                        payments: [],
                    }
                );
            }

            setIsModalOpen(false);
            setForm({ ...emptyForm });
            setEditingId(null);
            setIsCopying(false);

        } catch (error) {
            console.error('Firestore Save Error:', error);

            setSaveError(
                error.code
                    ? `${error.code}: ${error.message}`
                    : error.message
            );
        } finally {
            setIsSaving(false);
        }
    }

    // ==============================
    // BULK PENALTY FUNCTIONS
    // ==============================

    function openBulkModal() {
        if (!canWrite) return;

        setBulkDate('');
        setBulkRows([
            {
                memberId: '',
                reason: '',
                goalCount: '',
            },
        ]);

        setBulkError('');
        setIsBulkModalOpen(true);
    }

    function addBulkRow() {
        setBulkRows((oldRows) => [
            ...oldRows,
            {
                memberId: '',
                reason: '',
                goalCount: '',
            },
        ]);
    }

    function updateBulkRow(index, field, value) {
        setBulkRows((oldRows) =>
            oldRows.map((row, rowIndex) =>
                rowIndex === index
                    ? { ...row, [field]: value }
                    : row
            )
        );
    }

    function removeBulkRow(index) {
        setBulkRows((oldRows) =>
            oldRows.filter((_, rowIndex) => rowIndex !== index)
        );
    }

    function closeBulkModal() {
        if (isBulkSaving) return;

        setIsBulkModalOpen(false);
        setBulkDate('');
        setBulkRows([]);
        setBulkError('');
    }

    // Save multiple penalty entries using Firestore Batch.
    async function handleBulkSubmit(event) {
        event.preventDefault();

        if (!canWrite || isBulkSaving) return;

        if (!bulkDate) {
            setBulkError('Please select a date.');
            return;
        }

        if (bulkRows.length === 0) {
            setBulkError('Please add at least one employee.');
            return;
        }

        if (bulkRows.length > 500) {
            setBulkError('Maximum 500 entries can be created at once.');
            return;
        }

        const selectedIds = bulkRows.map((row) => row.memberId);

        if (selectedIds.some((id) => !id)) {
            setBulkError('Please select an employee for every row.');
            return;
        }

        if (new Set(selectedIds).size !== selectedIds.length) {
            setBulkError(
                'You cannot select the same employee more than once.'
            );
            return;
        }

        const preparedEntries = [];

        for (const row of bulkRows) {
            const selectedEmployee = activeMembers.find(
                (member) => member.memberId === row.memberId
            );

            const penaltyCount = Number(row.goalCount);
            const reason = row.reason.trim();

            if (!selectedEmployee) {
                setBulkError(
                    'One or more selected employees are not active.'
                );
                return;
            }

            if (!reason) {
                setBulkError(
                    'Please enter a reason for every employee.'
                );
                return;
            }

            if (
                !Number.isFinite(penaltyCount) ||
                penaltyCount <= 0 ||
                Math.round(penaltyCount * 4) !== penaltyCount * 4
            ) {
                setBulkError(
                    'Penalty Count must be a positive multiple of 0.25.'
                );
                return;
            }

            preparedEntries.push({
                member: selectedEmployee.name,
                memberId: selectedEmployee.memberId,
                reason,
                goalCount: penaltyCount,
                amount: penaltyCount * penaltyRate,
            });
        }

        try {
            setIsBulkSaving(true);
            setBulkError('');

            const batch = writeBatch(db);
            const entriesRef = collection(db, 'penaltyEntries');

            preparedEntries.forEach((entry) => {
                const newEntryRef = doc(entriesRef);

                batch.set(newEntryRef, {
                    date: bulkDate,
                    member: entry.member,
                    memberId: entry.memberId,
                    reason: entry.reason,
                    goalCount: entry.goalCount,
                    amount: entry.amount,
                    paidAmount: 0,
                    dueAmount: entry.amount,
                    status: 'Pending',
                    paymentDate: '',
                    payments: [],
                });
            });

            await batch.commit();

            setIsBulkModalOpen(false);
            setBulkDate('');
            setBulkRows([]);
            setBulkError('');

        } catch (error) {
            console.error('Bulk Penalty Save Error:', error);

            setBulkError(
                error.code
                    ? `${error.code}: ${error.message}`
                    : error.message
            );
        } finally {
            setIsBulkSaving(false);
        }
    }

    if (!isLoaded) {
        return (
            <main className="min-h-screen bg-stone-50 p-6 text-slate-800">
                <p className="font-medium">
                    Loading penalty entries from Firebase...
                </p>
            </main>
        );
    }

    const editingEntry = editingId
        ? entries.find((entry) => entry.id === editingId)
        : null;

    const editingMember = editingEntry
        ? findMemberForEntry(editingEntry)
        : null;

    const dropdownMembers = editingMember &&
        !activeMembers.some(
            (member) => member.memberId === editingMember.memberId
        )
        ? [...activeMembers, editingMember]
        : activeMembers;

    return (
        <main className="min-h-screen bg-white p-4 text-[#171717] sm:p-8">
            <div className="mx-auto max-w-7xl">

                {/* Page Heading */}
                <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight">
                            Penalty Entries
                        </h1>

                        <p className="mt-2 text-sm text-[#626A78]">
                            Manage and track all penalty records.
                        </p>
                    </div>

                    {canWrite && (
                        <div className="flex flex-wrap gap-2">
                            <button
                                type="button"
                                onClick={openBulkModal}
                                className="rounded-lg border border-[#D9DDE4] px-5 py-3 text-sm font-medium text-[#171717] transition hover:bg-[#F3F4F6]"
                            >
                                Bulk Penalty
                            </button>

                            <button
                                type="button"
                                onClick={openAddModal}
                                className="rounded-lg bg-[#1D1D1F] px-5 py-3 text-sm font-medium text-white transition hover:bg-black"
                            >
                                + Add Entry
                            </button>
                        </div>
                    )}
                </div>

                {/* Firebase Read Error */}
                {fetchError && (
                    <div className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                        <p className="font-semibold">
                            Failed to load data from Firebase.
                        </p>
                        <p className="mt-1">{fetchError}</p>
                    </div>
                )}

                {/* Entries Table */}
                <div className="overflow-hidden rounded-xl bg-white">
                    <div className="border-b border-[#E0E2E7] px-5 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                            <div>
                                <h2 className="text-sm font-semibold text-[#171717]">
                                    All entries
                                </h2>

                                <p className="mt-1 text-xs text-[#626A78]">
                                    Showing {filteredEntries.length} of {entries.length} entries
                                </p>
                            </div>

                            {/* Member, Month, and Date Filters */}
                            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap">
                                <select
                                    value={selectedMember}
                                    onChange={(event) =>
                                        setSelectedMember(event.target.value)
                                    }
                                    className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-2.5 text-sm text-[#171717] outline-none transition focus:border-[#777D87] sm:w-48"
                                >
                                    <option value="all">All Members</option>

                                    {availableMembers.map((member) => (
                                        <option key={member} value={member}>
                                            {member}
                                        </option>
                                    ))}
                                </select>

                                <select
                                    value={selectedMonth}
                                    onChange={(event) =>
                                        setSelectedMonth(event.target.value)
                                    }
                                    className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-2.5 text-sm text-[#171717] outline-none transition focus:border-[#777D87] sm:w-48"
                                >
                                    <option value="all">All Months</option>

                                    {availableMonths.map((month) => (
                                        <option key={month} value={month}>
                                            {new Date(
                                                `${month}-01T00:00:00`
                                            ).toLocaleDateString('en-US', {
                                                month: 'long',
                                                year: 'numeric',
                                            })}
                                        </option>
                                    ))}
                                </select>

                                <select
                                    value={selectedDateFilter}
                                    onChange={(event) =>
                                        setSelectedDateFilter(event.target.value)
                                    }
                                    className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-2.5 text-sm text-[#171717] outline-none transition focus:border-[#777D87] sm:w-44"
                                >
                                    <option value="all">All Dates</option>
                                    <option value="today">Today</option>
                                    <option value="week">This Week</option>
                                    <option value="custom">Custom Range</option>
                                </select>

                                {selectedDateFilter === 'custom' && (
                                    <>
                                        <input
                                            type="date"
                                            aria-label="Start date"
                                            value={startDate}
                                            max={endDate || undefined}
                                            onChange={(event) =>
                                                setStartDate(event.target.value)
                                            }
                                            className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-2.5 text-sm text-[#171717] outline-none transition focus:border-[#777D87] sm:w-40"
                                        />

                                        <input
                                            type="date"
                                            aria-label="End date"
                                            value={endDate}
                                            min={startDate || undefined}
                                            onChange={(event) =>
                                                setEndDate(event.target.value)
                                            }
                                            className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-2.5 text-sm text-[#171717] outline-none transition focus:border-[#777D87] sm:w-40"
                                        />
                                    </>
                                )}
                            </div>
                        </div>

                        {isDateRangeInvalid && (
                            <p className="mt-3 text-xs text-red-600">
                                Start date cannot be later than end date.
                            </p>
                        )}
                    </div>

                    {/* Table */}
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[1100px] text-left text-sm">
                            <thead className="bg-[#F6F7F9] text-[#626A78]">
                                <tr>
                                    <th className="px-4 py-3.5 font-medium">#</th>
                                    <th className="px-4 py-3.5 font-medium">Date</th>
                                    <th className="px-4 py-3.5 font-medium">Member</th>
                                    <th className="px-4 py-3.5 font-medium">Reason</th>
                                    <th className="px-4 py-3.5 text-center font-medium">Count</th>
                                    <th className="px-4 py-3.5 font-medium">Amount</th>
                                    <th className="px-4 py-3.5 font-medium">Status</th>
                                    <th className="px-4 py-3.5 font-medium">Payment date</th>

                                    {canWrite && (
                                        <th className="px-4 py-3.5 font-medium">
                                            Action
                                        </th>
                                    )}
                                </tr>
                            </thead>

                            <tbody>
                                {filteredEntries.map((entry, index) => (
                                    <tr
                                        key={entry.id}
                                        className="border-t border-[#E0E2E7] transition-colors hover:bg-[#FAFAFA]"
                                    >
                                        <td className="px-4 py-4 text-[#626A78]">
                                            {index + 1}
                                        </td>

                                        <td className="px-4 py-4 font-medium text-[#171717]">
                                            {entry.date || '—'}
                                        </td>

                                        <td className="px-4 py-4 font-medium text-[#171717]">
                                            {entry.member || '—'}
                                        </td>

                                        <td className="px-4 py-4 text-[#626A78]">
                                            {entry.reason || '—'}
                                        </td>

                                        <td className="px-4 py-4 text-center font-medium text-[#171717]">
                                            {entry.goalCount ?? '—'}
                                        </td>

                                        <td className="px-4 py-4 font-semibold text-[#171717]">
                                            {formatTaka(entry.amount)}
                                        </td>

                                        <td className="px-4 py-4">
                                            <span
                                                className={`inline-flex rounded-full px-3 py-1 text-xs font-medium ${entry.status === 'Paid'
                                                    ? 'bg-[#1D1D1F] text-white'
                                                    : entry.status === 'Partial'
                                                        ? 'border border-[#D9DDE4] bg-white text-[#626A78]'
                                                        : 'border border-[#E0E2E7] bg-[#F6F7F9] text-[#626A78]'
                                                    }`}
                                            >
                                                {entry.status}
                                            </span>
                                        </td>

                                        <td className="px-4 py-4 text-[#626A78]">
                                            {entry.paymentDate || '—'}
                                        </td>

                                        {canWrite && (
                                            <td className="px-4 py-4">
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => openEditModal(entry)}
                                                        className="rounded-md border border-[#D9DDE4] px-3 py-1.5 text-xs font-medium text-[#171717] transition hover:bg-[#F3F4F6]"
                                                    >
                                                        Edit
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => openCopyModal(entry)}
                                                        className="rounded-md border border-[#D9DDE4] px-3 py-1.5 text-xs font-medium text-[#171717] transition hover:bg-[#F3F4F6]"
                                                    >
                                                        Copy
                                                    </button>

                                                    {entry.status === 'Pending' && (
                                                        <button
                                                            type="button"
                                                            onClick={() => openDeleteModal(entry)}
                                                            className="rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50"
                                                        >
                                                            Delete
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        )}
                                    </tr>
                                ))}

                                {filteredEntries.length === 0 && (
                                    <tr>
                                        <td
                                            colSpan={canWrite ? 9 : 8}
                                            className="px-6 py-16 text-center"
                                        >
                                            <p className="font-medium text-[#171717]">
                                                {hasActiveFilters
                                                    ? 'No matching entries found.'
                                                    : 'No entries yet.'}
                                            </p>

                                            <p className="mt-1 text-sm text-[#858B97]">
                                                {hasActiveFilters
                                                    ? 'Try changing your filters.'
                                                    : canWrite
                                                        ? 'Click Add Entry to create your first record.'
                                                        : 'No penalty entries are available.'}
                                            </p>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            {/* Add/Edit/Copy Modal */}
            {isModalOpen && canWrite && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4"
                    onMouseDown={(event) => {
                        if (
                            event.target === event.currentTarget &&
                            !isSaving
                        ) {
                            closeModal();
                        }
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="entry-title"
                        className="my-auto w-full max-w-2xl rounded-xl border border-[#E0E2E7] bg-white shadow-xl"
                    >
                        <div className="flex items-center justify-between border-b border-[#E0E2E7] px-6 py-5">
                            <div>
                                <h2
                                    id="entry-title"
                                    className="text-xl font-semibold text-[#171717]"
                                >
                                    {editingId !== null
                                        ? 'Edit Entry'
                                        : isCopying
                                            ? 'Copy Previous Penalty'
                                            : 'Add New Entry'}
                                </h2>

                                <p className="mt-1 text-sm text-[#858B97]">
                                    {isCopying
                                        ? 'Review the copied details and choose a new date.'
                                        : 'Fill in the penalty details below.'}
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={closeModal}
                                disabled={isSaving}
                                aria-label="Close modal"
                                className="rounded-lg px-3 py-2 text-2xl text-[#626A78] transition hover:bg-[#F3F4F6] disabled:opacity-50"
                            >
                                ×
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} className="p-6">
                            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                                <div>
                                    <label className="mb-2 block text-sm font-medium text-[#171717]">
                                        Date *
                                    </label>

                                    <input
                                        type="date"
                                        name="date"
                                        value={form.date}
                                        onChange={handleChange}
                                        required
                                        className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-3 text-sm outline-none transition focus:border-[#777D87]"
                                    />
                                </div>

                                <div>
                                    <label className="mb-2 block text-sm font-medium text-[#171717]">
                                        Member *
                                    </label>

                                    <select
                                        name="memberId"
                                        value={
                                            form.memberId ||
                                            (form.member
                                                ? `legacy:${form.member}`
                                                : '')
                                        }
                                        onChange={handleChange}
                                        required
                                        className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-3 text-sm outline-none transition focus:border-[#777D87]"
                                    >
                                        <option value="">Select member</option>

                                        {dropdownMembers.map((member) => (
                                            <option
                                                key={member.memberId}
                                                value={member.memberId}
                                            >
                                                {member.name}
                                                {member.status === 'inactive'
                                                    ? ' (Inactive)'
                                                    : ''}
                                            </option>
                                        ))}

                                        {form.member && !form.memberId &&
                                            !members.some(
                                                (member) =>
                                                    (member.name || '').trim().toLowerCase() ===
                                                    form.member.trim().toLowerCase()
                                            ) && (
                                                <option
                                                    value={`legacy:${form.member}`}
                                                    disabled
                                                >
                                                    {form.member} (Legacy Entry)
                                                </option>
                                            )}
                                    </select>
                                </div>

                                <div className="sm:col-span-2">
                                    <label className="mb-2 block text-sm font-medium text-[#171717]">
                                        Reason *
                                    </label>

                                    <textarea
                                        name="reason"
                                        value={form.reason}
                                        onChange={handleChange}
                                        placeholder="Enter reason for penalty"
                                        required
                                        rows={3}
                                        className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-3 text-sm outline-none transition placeholder:text-[#9298A3] focus:border-[#777D87]"
                                    />
                                </div>

                                <div>
                                    <label className="mb-2 block text-sm font-medium text-[#171717]">
                                        Penalty Count *
                                    </label>

                                    <input
                                        type="number"
                                        name="goalCount"
                                        value={form.goalCount}
                                        onChange={handleChange}
                                        placeholder="e.g. 0.25, 0.5, 1"
                                        min="0.25"
                                        step="0.25"
                                        required
                                        className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-3 text-sm outline-none transition focus:border-[#777D87]"
                                    />

                                    <p className="mt-1 text-xs text-[#858B97]">
                                        1 penalty = ৳50
                                    </p>
                                </div>

                                <div>
                                    <label className="mb-2 block text-sm font-medium text-[#171717]">
                                        Amount (৳)
                                    </label>

                                    <input
                                        type="text"
                                        value={formatTaka(amount)}
                                        readOnly
                                        className="w-full cursor-not-allowed rounded-lg border border-[#D9DDE4] bg-[#F6F7F9] px-3 py-3 text-sm text-[#626A78] outline-none"
                                    />

                                    <p className="mt-1 text-xs text-[#858B97]">
                                        Amount is calculated automatically.
                                    </p>
                                </div>
                            </div>

                            <div className="mt-5 rounded-lg border border-[#E0E2E7] bg-[#F6F7F9] p-3 text-sm text-[#626A78]">
                                Payment status and payment date will be managed
                                from the Member Summary page.
                            </div>

                            {saveError && (
                                <div className="mt-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                                    {saveError}
                                </div>
                            )}

                            <div className="mt-8 flex justify-end gap-3 border-t border-[#E0E2E7] pt-5">
                                <button
                                    type="button"
                                    onClick={closeModal}
                                    disabled={isSaving}
                                    className="rounded-lg border border-[#D9DDE4] px-5 py-3 text-sm font-medium text-[#626A78] transition hover:bg-[#F6F7F9] disabled:opacity-50"
                                >
                                    Cancel
                                </button>

                                <button
                                    type="submit"
                                    disabled={isSaving}
                                    className="rounded-lg bg-[#1D1D1F] px-6 py-3 text-sm font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {isSaving
                                        ? 'Saving...'
                                        : editingId !== null
                                            ? 'Save Changes'
                                            : isCopying
                                                ? 'Create Entry'
                                                : 'Add Entry'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Bulk Penalty Modal */}
            {isBulkModalOpen && canWrite && (
                <div
                    className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/40 p-4"
                    onMouseDown={(event) => {
                        if (
                            event.target === event.currentTarget &&
                            !isBulkSaving
                        ) {
                            closeBulkModal();
                        }
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="bulk-penalty-title"
                        className="my-auto w-full max-w-3xl rounded-xl border border-[#E0E2E7] bg-white shadow-xl"
                    >
                        {/* Modal Header */}
                        <div className="flex items-center justify-between border-b border-[#E0E2E7] px-6 py-5">
                            <div>
                                <h2
                                    id="bulk-penalty-title"
                                    className="text-xl font-semibold text-[#171717]"
                                >
                                    Bulk Penalty
                                </h2>

                                <p className="mt-1 text-sm text-[#858B97]">
                                    Create individual penalties for multiple employees.
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={closeBulkModal}
                                disabled={isBulkSaving}
                                aria-label="Close modal"
                                className="rounded-lg px-3 py-2 text-2xl text-[#626A78] transition hover:bg-[#F3F4F6] disabled:opacity-50"
                            >
                                ×
                            </button>
                        </div>

                        <form onSubmit={handleBulkSubmit} className="p-6">
                            {/* Common Date */}
                            <div className="mb-6">
                                <label className="mb-2 block text-sm font-medium text-[#171717]">
                                    Common Date *
                                </label>

                                <input
                                    type="date"
                                    value={bulkDate}
                                    onChange={(event) =>
                                        setBulkDate(event.target.value)
                                    }
                                    required
                                    disabled={isBulkSaving}
                                    className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-3 text-sm outline-none transition focus:border-[#777D87] sm:max-w-xs"
                                />
                            </div>

                            {/* Employee Rows */}
                            <div className="space-y-4">
                                <div className="flex items-center justify-between gap-3">
                                    <h3 className="text-sm font-semibold text-[#171717]">
                                        Employee Penalty Details
                                    </h3>

                                    <span className="text-xs text-[#858B97]">
                                        {bulkRows.length} employees added
                                    </span>
                                </div>

                                {bulkRows.map((row, index) => {
                                    const rowAmount =
                                        Number(row.goalCount || 0) * penaltyRate;

                                    const availableRowMembers = activeMembers.filter(
                                        (member) =>
                                            member.memberId === row.memberId ||
                                            !bulkRows.some(
                                                (otherRow, otherIndex) =>
                                                    otherIndex !== index &&
                                                    otherRow.memberId === member.memberId
                                            )
                                    );

                                    return (
                                        <div
                                            key={index}
                                            className="rounded-xl border border-[#E0E2E7] p-4"
                                        >
                                            <div className="mb-4 flex items-center justify-between">
                                                <h4 className="text-sm font-semibold text-[#171717]">
                                                    Employee {index + 1}
                                                </h4>

                                                <button
                                                    type="button"
                                                    onClick={() => removeBulkRow(index)}
                                                    disabled={isBulkSaving}
                                                    className="text-xs font-medium text-red-600 transition hover:text-red-700 disabled:opacity-50"
                                                >
                                                    Remove
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                                {/* Employee */}
                                                <div className="sm:col-span-2">
                                                    <label className="mb-2 block text-sm font-medium text-[#171717]">
                                                        Employee *
                                                    </label>

                                                    <select
                                                        value={row.memberId}
                                                        onChange={(event) =>
                                                            updateBulkRow(
                                                                index,
                                                                'memberId',
                                                                event.target.value
                                                            )
                                                        }
                                                        required
                                                        disabled={isBulkSaving}
                                                        className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-3 text-sm outline-none transition focus:border-[#777D87]"
                                                    >
                                                        <option value="">
                                                            Select employee
                                                        </option>

                                                        {availableRowMembers.map((member) => (
                                                            <option
                                                                key={member.memberId}
                                                                value={member.memberId}
                                                            >
                                                                {member.name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>

                                                {/* Individual Reason */}
                                                <div className="sm:col-span-2">
                                                    <label className="mb-2 block text-sm font-medium text-[#171717]">
                                                        Reason *
                                                    </label>

                                                    <textarea
                                                        value={row.reason}
                                                        onChange={(event) =>
                                                            updateBulkRow(
                                                                index,
                                                                'reason',
                                                                event.target.value
                                                            )
                                                        }
                                                        placeholder="Enter penalty reason"
                                                        required
                                                        rows={2}
                                                        disabled={isBulkSaving}
                                                        className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-3 text-sm outline-none transition placeholder:text-[#9298A3] focus:border-[#777D87]"
                                                    />
                                                </div>

                                                {/* Individual Penalty Count */}
                                                <div>
                                                    <label className="mb-2 block text-sm font-medium text-[#171717]">
                                                        Penalty Count *
                                                    </label>

                                                    <input
                                                        type="number"
                                                        value={row.goalCount}
                                                        onChange={(event) =>
                                                            updateBulkRow(
                                                                index,
                                                                'goalCount',
                                                                event.target.value
                                                            )
                                                        }
                                                        placeholder="e.g. 0.5, 1, 2"
                                                        min="0.25"
                                                        step="0.25"
                                                        required
                                                        disabled={isBulkSaving}
                                                        className="w-full rounded-lg border border-[#D9DDE4] bg-white px-3 py-3 text-sm outline-none transition focus:border-[#777D87]"
                                                    />
                                                </div>

                                                {/* Automatic Amount */}
                                                <div>
                                                    <label className="mb-2 block text-sm font-medium text-[#171717]">
                                                        Amount
                                                    </label>

                                                    <div className="rounded-lg border border-[#D9DDE4] bg-[#F6F7F9] px-3 py-3 text-sm font-semibold text-[#171717]">
                                                        {formatTaka(rowAmount)}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Add Another Employee */}
                            <button
                                type="button"
                                onClick={addBulkRow}
                                disabled={isBulkSaving}
                                className="mt-4 rounded-lg border border-dashed border-[#B8BEC8] px-4 py-3 text-sm font-medium text-[#626A78] transition hover:bg-[#F6F7F9] disabled:opacity-50"
                            >
                                + Add Another Employee
                            </button>

                            {/* Total Summary */}
                            <div className="mt-6 rounded-xl bg-[#F6F7F9] p-4">
                                <div className="flex items-center justify-between text-sm">
                                    <span className="text-[#626A78]">
                                        Total Employees
                                    </span>

                                    <span className="font-semibold text-[#171717]">
                                        {bulkRows.length}
                                    </span>
                                </div>

                                <div className="mt-3 flex items-center justify-between">
                                    <span className="text-sm text-[#626A78]">
                                        Total Penalty
                                    </span>

                                    <span className="text-xl font-bold text-[#171717]">
                                        {formatTaka(bulkTotalAmount)}
                                    </span>
                                </div>
                            </div>

                            {/* Bulk Error */}
                            {bulkError && (
                                <div className="mt-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                                    {bulkError}
                                </div>
                            )}

                            {/* Footer */}
                            <div className="mt-6 flex justify-end gap-3 border-t border-[#E0E2E7] pt-5">
                                <button
                                    type="button"
                                    onClick={closeBulkModal}
                                    disabled={isBulkSaving}
                                    className="rounded-lg border border-[#D9DDE4] px-5 py-3 text-sm font-medium text-[#626A78] transition hover:bg-[#F6F7F9] disabled:opacity-50"
                                >
                                    Cancel
                                </button>

                                <button
                                    type="submit"
                                    disabled={
                                        isBulkSaving ||
                                        bulkRows.length === 0
                                    }
                                    className="rounded-lg bg-[#1D1D1F] px-6 py-3 text-sm font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {isBulkSaving
                                        ? 'Creating Entries...'
                                        : `Create ${bulkRows.length} Entries`}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            {isDeleteModalOpen && deletingEntry && canWrite && (
                <div
                    className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"
                    onMouseDown={(event) => {
                        if (
                            event.target === event.currentTarget &&
                            !isDeleting
                        ) {
                            closeDeleteModal();
                        }
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="delete-title"
                        className="w-full max-w-md rounded-xl border border-[#E0E2E7] bg-white p-6 shadow-xl"
                    >
                        <h2
                            id="delete-title"
                            className="text-xl font-semibold text-[#171717]"
                        >
                            Delete Penalty Entry?
                        </h2>

                        <p className="mt-2 text-sm leading-6 text-[#626A78]">
                            Are you sure you want to delete this penalty entry?
                            This action cannot be undone.
                        </p>

                        <div className="mt-5 rounded-lg bg-[#F6F7F9] p-4 text-sm">
                            <div className="flex justify-between gap-3">
                                <span className="text-[#626A78]">Member</span>
                                <span className="font-medium text-[#171717]">
                                    {deletingEntry.member}
                                </span>
                            </div>

                            <div className="mt-2 flex justify-between gap-3">
                                <span className="text-[#626A78]">Date</span>
                                <span className="font-medium text-[#171717]">
                                    {deletingEntry.date}
                                </span>
                            </div>

                            <div className="mt-2 flex justify-between gap-3">
                                <span className="text-[#626A78]">Amount</span>
                                <span className="font-semibold text-[#171717]">
                                    {formatTaka(deletingEntry.amount)}
                                </span>
                            </div>
                        </div>

                        <p className="mt-4 text-xs text-red-600">
                            Only pending entries can be deleted. Partial and paid
                            entries cannot be deleted.
                        </p>

                        {deleteError && (
                            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                                {deleteError}
                            </div>
                        )}

                        <div className="mt-6 flex justify-end gap-3">
                            <button
                                type="button"
                                onClick={closeDeleteModal}
                                disabled={isDeleting}
                                className="rounded-lg border border-[#D9DDE4] px-5 py-3 text-sm font-medium text-[#626A78] transition hover:bg-[#F6F7F9] disabled:opacity-50"
                            >
                                Cancel
                            </button>

                            <button
                                type="button"
                                onClick={handleDeleteEntry}
                                disabled={isDeleting}
                                className="rounded-lg bg-red-600 px-5 py-3 text-sm font-medium text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {isDeleting ? 'Deleting...' : 'Yes, Delete'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}
