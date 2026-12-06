
'use client';

import { useEffect, useState, useRef } from 'react';
import {
    addDoc,
    collection,
    doc,
    getDocs,
    onSnapshot,
    serverTimestamp,
    updateDoc,
    writeBatch,
} from 'firebase/firestore';

import { db } from '@/Lib/firebase';
import { useAuth } from '@/Context/AuthContext';
import DashboardLayout from '@/Component/DashboardLayout';

// পুরোনো Static Employee List
const oldEmployees = [
    'Sabbir Alam',
    'nurr',
    'Mahbubul Hasan',
    'Sourav G.',
    'Abu Nayem',
    'Md Riyad',
    'Ziko',
    'NeoMahin',
    'Raquib',
    'Shakir Alam',
    'Khalid Hasan',
    'aurpa',
    'Taj',
    'Salman Farshe',
    'Abir',
];

export default function UserManagement() {
    const { user, loading: authLoading } = useAuth();

    const [members, setMembers] = useState([]);
    const [isLoading, setIsLoading] = useState(true);

    const [searchTerm, setSearchTerm] = useState('');
    const [selectedStatus, setSelectedStatus] = useState('all');

    const [showAddForm, setShowAddForm] = useState(false);
    const [employeeName, setEmployeeName] = useState('');

    const [isSaving, setIsSaving] = useState(false);
    const [isDeactivating, setIsDeactivating] = useState('');

    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    const migrationStarted = useRef(false);

    // Automatically migrate old employees to Firestore
    useEffect(() => {
        if (authLoading || !user || migrationStarted.current) return;

        migrationStarted.current = true;

        const migrateEmployees = async () => {
            try {
                const membersRef = collection(db, 'members');

                // Existing employees fetch
                const snapshot = await getDocs(membersRef);

                // Existing employee names
                const existingNames = new Set(
                    snapshot.docs.map((document) =>
                        (document.data().name || '')
                            .trim()
                            .toLowerCase()
                    )
                );

                // Find employees that do not exist yet
                const missingEmployees = oldEmployees.filter(
                    (name) =>
                        !existingNames.has(name.trim().toLowerCase())
                );

                if (missingEmployees.length === 0) {
                    return;
                }

                const batch = writeBatch(db);

                missingEmployees.forEach((name) => {
                    // Deterministic ID prevents duplicate writes
                    // for the same legacy employee name.
                    const memberId =
                        `legacy_${encodeURIComponent(
                            name.trim().toLowerCase()
                        )}`;

                    const memberRef = doc(db, 'members', memberId);

                    batch.set(memberRef, {
                        name,
                        status: 'active',
                        createdAt: serverTimestamp(),
                        updatedAt: serverTimestamp(),
                    });
                });

                await batch.commit();

                setSuccess(
                    `${missingEmployees.length} old employee(s) imported successfully.`
                );

            } catch (error) {
                console.error('Employee migration error:', error);
                setError('Unable to automatically import old employees.');
                migrationStarted.current = false;
            }
        };

        migrateEmployees();
    }, [user, authLoading]);

    // Fetch employees from Firestore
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
                setIsLoading(false);
            },
            (error) => {
                console.error('Error fetching members:', error);
                setError('Unable to load employees.');
                setIsLoading(false);
            }
        );

        return () => unsubscribe();
    }, []);

    // Add new employee
    const handleAddEmployee = async (event) => {
        event.preventDefault();

        const name = employeeName.trim();

        if (!name) {
            setError('Please enter employee name.');
            return;
        }

        const alreadyExists = members.some(
            (member) =>
                (member.name || '').trim().toLowerCase() ===
                name.toLowerCase()
        );

        if (alreadyExists) {
            setError('This employee already exists.');
            return;
        }

        setIsSaving(true);
        setError('');
        setSuccess('');

        try {
            await addDoc(collection(db, 'members'), {
                name,
                status: 'active',
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });

            setEmployeeName('');
            setShowAddForm(false);
            setSuccess('Employee added successfully.');
        } catch (error) {
            console.error('Error adding employee:', error);
            setError('Failed to add employee. Please try again.');
        } finally {
            setIsSaving(false);
        }
    };

    // Deactivate employee
    const handleDeactivate = async (member) => {
        if (!user || authLoading || isDeactivating) return;

        const confirmed = window.confirm(
            `Are you sure you want to deactivate ${member.name}?`
        );

        if (!confirmed) return;

        setIsDeactivating(member.memberId);
        setError('');
        setSuccess('');

        try {
            await updateDoc(doc(db, 'members', member.memberId), {
                status: 'inactive',
                updatedAt: serverTimestamp(),
            });

            setSuccess(`${member.name} has been deactivated successfully.`);
        } catch (error) {
            console.error('Error deactivating employee:', error);
            setError('Failed to deactivate employee. Please try again.');
        } finally {
            setIsDeactivating('');
        }
    };

    // Search and status filter
    const filteredMembers = members.filter((member) => {
        const matchesSearch = (member.name || '')
            .toLowerCase()
            .includes(searchTerm.toLowerCase());

        const matchesStatus =
            selectedStatus === 'all' ||
            (member.status || 'active') === selectedStatus;

        return matchesSearch && matchesStatus;
    });

    const activeCount = members.filter(
        (member) => (member.status || 'active') === 'active'
    ).length;

    const inactiveCount = members.filter(
        (member) => member.status === 'inactive'
    ).length;

    return (
        <DashboardLayout>
            <div className="min-h-screen bg-stone-50 text-[#171717]">

                {/* Page Header */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h1 className="text-2xl font-semibold">
                            User Management
                        </h1>

                        <p className="mt-1 text-sm text-[#626A78]">
                            Manage your employees and their account status.
                        </p>
                    </div>

                    {user && !authLoading && (
                        <button
                            onClick={() => {
                                setShowAddForm(!showAddForm);
                                setError('');
                                setSuccess('');
                            }}
                            className="bg-[#171717] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-black"
                        >
                            {showAddForm ? 'Cancel' : '+ Add Employee'}
                        </button>
                    )}
                </div>

                {/* Add Employee Form */}
                {showAddForm && user && !authLoading && (
                    <div className="mt-6 border border-gray-200 bg-white p-5">
                        <h2 className="text-base font-semibold">
                            Add New Employee
                        </h2>

                        <form
                            onSubmit={handleAddEmployee}
                            className="mt-4 flex flex-col gap-3 sm:flex-row"
                        >
                            <input
                                type="text"
                                value={employeeName}
                                onChange={(event) =>
                                    setEmployeeName(event.target.value)
                                }
                                placeholder="Enter employee name"
                                className="w-full border border-gray-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-[#171717]"
                            />

                            <button
                                type="submit"
                                disabled={isSaving}
                                className="shrink-0 bg-[#171717] px-6 py-2.5 text-sm font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {isSaving ? 'Saving...' : 'Save Employee'}
                            </button>
                        </form>
                    </div>
                )}

                {/* Messages */}
                {error && (
                    <div className="mt-4 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
                        {error}
                    </div>
                )}

                {success && (
                    <div className="mt-4 border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
                        {success}
                    </div>
                )}

                {/* Employee Summary */}
                <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="border border-gray-200 bg-white p-5">
                        <p className="text-sm text-[#626A78]">
                            Total Employees
                        </p>
                        <h2 className="mt-2 text-2xl font-semibold">
                            {members.length}
                        </h2>
                    </div>

                    <div className="border border-gray-200 bg-white p-5">
                        <p className="text-sm text-[#626A78]">
                            Active Employees
                        </p>
                        <h2 className="mt-2 text-2xl font-semibold">
                            {activeCount}
                        </h2>
                    </div>

                    <div className="border border-gray-200 bg-white p-5">
                        <p className="text-sm text-[#626A78]">
                            Inactive Employees
                        </p>
                        <h2 className="mt-2 text-2xl font-semibold">
                            {inactiveCount}
                        </h2>
                    </div>
                </div>

                {/* Employee List */}
                <div className="mt-8">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 className="text-lg font-semibold">
                                Employee List
                            </h2>

                            <p className="mt-1 text-sm text-[#626A78]">
                                {filteredMembers.length} employees found
                            </p>
                        </div>

                        <div className="flex flex-col gap-3 sm:flex-row">
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(event) =>
                                    setSearchTerm(event.target.value)
                                }
                                placeholder="Search employee..."
                                className="w-full border border-gray-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-[#171717] sm:w-56"
                            />

                            <select
                                value={selectedStatus}
                                onChange={(event) =>
                                    setSelectedStatus(event.target.value)
                                }
                                className="border border-gray-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-[#171717]"
                            >
                                <option value="all">All Employees</option>
                                <option value="active">Active</option>
                                <option value="inactive">Inactive</option>
                            </select>
                        </div>
                    </div>

                    {/* Employee Table */}
                    <div className="mt-4 overflow-x-auto bg-white">
                        <table className="w-full min-w-[700px] text-left text-sm">
                            <thead className="border-b border-gray-200 bg-gray-50 text-[#626A78]">
                                <tr>
                                    <th className="px-5 py-4 font-medium">
                                        Employee Name
                                    </th>

                                    <th className="px-5 py-4 font-medium">
                                        Employee ID
                                    </th>

                                    <th className="px-5 py-4 font-medium">
                                        Status
                                    </th>

                                    {user && !authLoading && (
                                        <th className="px-5 py-4 font-medium">
                                            Action
                                        </th>
                                    )}
                                </tr>
                            </thead>

                            <tbody>
                                {isLoading ? (
                                    <tr>
                                        <td
                                            colSpan={user && !authLoading ? 4 : 3}
                                            className="px-5 py-10 text-center text-[#626A78]"
                                        >
                                            Loading employees...
                                        </td>
                                    </tr>
                                ) : filteredMembers.length === 0 ? (
                                    <tr>
                                        <td
                                            colSpan={user && !authLoading ? 4 : 3}
                                            className="px-5 py-10 text-center text-[#626A78]"
                                        >
                                            No employees found.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredMembers.map((member) => {
                                        const status =
                                            member.status || 'active';

                                        return (
                                            <tr
                                                key={member.memberId}
                                                className="border-b border-gray-100 last:border-0"
                                            >
                                                <td className="px-5 py-4 font-medium text-[#171717]">
                                                    {member.name}
                                                </td>

                                                <td className="px-5 py-4 text-[#626A78]">
                                                    {member.memberId}
                                                </td>

                                                <td className="px-5 py-4">
                                                    <span
                                                        className={`inline-block px-2.5 py-1 text-xs font-medium ${status === 'active'
                                                            ? 'bg-green-50 text-green-700'
                                                            : 'bg-gray-100 text-gray-600'
                                                            }`}
                                                    >
                                                        {status
                                                            .charAt(0)
                                                            .toUpperCase() +
                                                            status.slice(1)}
                                                    </span>
                                                </td>

                                                {user && !authLoading && (
                                                    <td className="px-5 py-4">
                                                        {status === 'active' && (
                                                            <button
                                                                onClick={() =>
                                                                    handleDeactivate(member)
                                                                }
                                                                disabled={
                                                                    isDeactivating === member.memberId
                                                                }
                                                                className="text-sm font-medium text-red-600 transition hover:text-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                                                            >
                                                                {isDeactivating === member.memberId
                                                                    ? 'Deactivating...'
                                                                    : 'Deactivate'}
                                                            </button>
                                                        )}

                                                        {status === 'inactive' && (
                                                            <span className="text-sm text-gray-400">
                                                                —
                                                            </span>
                                                        )}
                                                    </td>
                                                )}
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </DashboardLayout>
    );
}
