// The complete role matrix is in docs/permissions.md.

// Throws unless the role may change the settings of a project's services and
// monitors. Members may only view them and create monitors.
function assertCanManage(role, resources) {
    if (["OWNER", "ADMIN"].includes(role)) return;

    const error = new Error(`You do not have permission to modify ${resources}`);
    error.statusCode = 403;
    throw error;
}

module.exports = { assertCanManage };
