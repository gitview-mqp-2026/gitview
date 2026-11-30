export const studentFields = (student) => ({
    name: student.name ?? "",
    username: student.username ?? "",
    email: student.email ?? "",
});

export const studentLabel = (student) => student.name || student.username || student.email || `Student ${student.userID}`;

export function rosterOperations(students, drafts, merges, removals) {
    const edits = [];
    const pendingMerges = [];
    const pendingRemovals = [];
    const byId = new Map(students.map((student) => [student.userID, student]));
    for (const student of students) {
        const { userID } = student;
        if (removals[userID]) pendingRemovals.push({ kind: "remove", student });
        else if (merges[userID]) pendingMerges.push({ kind: "merge", student, target: byId.get(merges[userID]) });
        else {
            const fields = Object.fromEntries(Object.entries(studentFields(student))
                .filter(([key, value]) => drafts[userID][key].trim() !== value.trim())
                .map(([key]) => [key, drafts[userID][key].trim()]));
            if (Object.keys(fields).length) edits.push({ kind: "edit", student, fields });
        }
    }
    return [...edits, ...pendingMerges, ...pendingRemovals];
}

export function rebaseRosterEdits(students, pending) {
    const byId = new Map(students.map((student) => [student.userID, student]));
    const drafts = Object.fromEntries(students.map((student) => [student.userID, studentFields(student)]));
    const merges = {};
    const removals = {};
    const review = [];
    const sameStudent = (before, after) => after && before.teamID === after.teamID &&
        Object.entries(studentFields(before)).every(([key, value]) => studentFields(after)[key] === value);

    for (const { kind, student, fields, target } of pending) {
        const { userID } = student;
        const current = byId.get(userID);
        const label = studentLabel(student);
        if (!current) {
            review.push(`${label} is no longer in this team. Check the roster for the outcome.`);
        } else if (kind === "edit") {
            for (const [key, value] of Object.entries(fields)) {
                const latest = drafts[userID][key];
                if (latest !== value && latest !== studentFields(student)[key]) {
                    review.push(`${label} — ${key} is now “${latest || "empty"}”. Re-enter the edit if it is still needed.`);
                } else {
                    drafts[userID][key] = value;
                }
            }
        } else if (!sameStudent(student, current) || (kind === "merge" && !sameStudent(target, byId.get(target.userID)))) {
            review.push(`${label} or the merge target changed. Select the action again after reviewing the roster.`);
        } else if (kind === "merge") {
            merges[userID] = target.userID;
        } else {
            removals[userID] = true;
        }
    }
    return { drafts, merges, removals, review };
}
