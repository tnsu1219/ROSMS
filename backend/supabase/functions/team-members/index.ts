
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

type ServiceClient = SupabaseClient<any, "public", "public", any, any>;

type TeamProfile = {
  id: string;
  full_name: string;
  email: string;
  role: string;
  branch_id: string | null;
};

const allowedRoles = new Set([
  "admin",
  "manager",
  "cashier",
  "inventory_officer",
]);

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "RequestError";
  }
}

function getCorsHeaders(request: Request): Record<string, string> {
  const configuredOrigin = Deno.env.get("ALLOWED_ORIGIN");
  const requestOrigin = request.headers.get("Origin");

  const allowOrigin = configuredOrigin
    ? configuredOrigin
    : "*";

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers":
      "authorization, apikey, x-client-info, content-type, x-supabase-api-version",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// Supports both json(request, status, body) and json(status, body, request).
function json(
  first: Request | number,
  second: number | Record<string, unknown>,
  third?: Record<string, unknown> | Request,
): Response {
  let request: Request | undefined;
  let status: number;
  let body: Record<string, unknown>;

  if (first instanceof Request) {
    request = first;
    status = second as number;
    body = third as Record<string, unknown>;
  } else {
    status = first;
    body = second as Record<string, unknown>;
    request = third instanceof Request ? third : undefined;
  }

  const headers = request
    ? getCorsHeaders(request)
    : {
        "Access-Control-Allow-Origin":
          Deno.env.get("ALLOWED_ORIGIN") || "*",
        "Access-Control-Allow-Headers":
          "authorization, apikey, x-client-info, content-type, x-supabase-api-version",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      };

  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      "Content-Type": "application/json",
    },
  });
}

function requiredText(
  value: unknown,
  label: string,
  maxLength: number,
): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > maxLength
  ) {
    throw new RequestError(
      400,
      `${label} is required and must be no more than ${maxLength} characters.`,
    );
  }

  return value.trim();
}

function parseRole(value: unknown): string {
  if (typeof value !== "string" || !allowedRoles.has(value)) {
    throw new RequestError(400, "Choose a valid team member role.");
  }

  return value;
}

async function validateBranch(
  service: ServiceClient,
  branchId: unknown,
  organizationId: string,
): Promise<string | null> {
  if (
    branchId === null ||
    branchId === undefined ||
    branchId === ""
  ) {
    return null;
  }

  if (typeof branchId !== "string" || !uuidPattern.test(branchId)) {
    throw new RequestError(400, "Choose a valid branch.");
  }

  const { data, error } = await service
    .from("branches")
    .select("id")
    .eq("id", branchId)
    .eq("organization_id", organizationId)
    .eq("active", true)
    .maybeSingle();

  if (error) throw new RequestError(500, error.message);

  if (!data) {
    throw new RequestError(400, "Branch not found or inactive.");
  }

  return data.id;
}

async function requireMember(
  service: ServiceClient,
  userId: unknown,
  organizationId: string,
) {
  if (typeof userId !== "string" || !uuidPattern.test(userId)) {
    throw new RequestError(400, "Choose a valid team member.");
  }

  const { data, error } = await service
    .from("profiles")
    .select("id, role, organization_id")
    .eq("id", userId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error) throw new RequestError(500, error.message);

  if (!data) {
    throw new RequestError(
      404,
      "That team member is not in your organization.",
    );
  }

  return data;
}

async function ensureAnotherAdmin(
  service: ServiceClient,
  organizationId: string,
) {
  const { count, error } = await service
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("role", "admin");

  if (error) throw new RequestError(500, error.message);

  if ((count || 0) <= 1) {
    throw new RequestError(
      400,
      "Promote another administrator before removing or demoting this one.",
    );
  }
}

async function deletePendingInvite(
  service: ServiceClient,
  email: string,
): Promise<string> {
  const { error } = await service
    .from("team_invites")
    .delete()
    .eq("email", email);

  return error?.message || "";
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return new Response("ok", {
      headers: getCorsHeaders(request),
    });
  }

  if (request.method !== "POST") {
    return json(request, 405, {
      error: "Method not allowed.",
    });
  }

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!url || !anonKey || !serviceKey) {
      throw new RequestError(
        500,
        "Team management is not configured on the server.",
      );
    }

    let body: Record<string, unknown>;

    try {
      body = await request.json();
    } catch {
      throw new RequestError(400, "Request body must be valid JSON.");
    }

    const service = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // Customer signup is public, but the organization and email
    // must be validated before creating an account.
    if (body.action === "customer-signup") {
      const fullName = requiredText(body.fullName, "Full name", 160);
      const email = requiredText(
        body.email,
        "Email address",
        254,
      ).toLowerCase();

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new RequestError(400, "Enter a valid email address.");
      }

      const password =
        typeof body.password === "string" ? body.password : "";

      if (password.length < 8) {
        throw new RequestError(
          400,
          "Use at least 8 characters for the password.",
        );
      }

      const organizationId = requiredText(
        body.organizationId,
        "Store",
        36,
      );

      if (!uuidPattern.test(organizationId)) {
        throw new RequestError(400, "Choose a valid store.");
      }

      const branchId = await validateBranch(
        service,
        body.branchId,
        organizationId,
      );
      if (!branchId) {
        throw new RequestError(400, "Choose an active pickup branch.");
      }

      const phone =
        typeof body.phone === "string" ? body.phone.trim() : "";

      if (phone.length > 40) {
        throw new RequestError(
          400,
          "Phone number must be no more than 40 characters.",
        );
      }

      const { data: branches, error: branchesError } = await service
        .from("branches")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("active", true)
        .limit(1);

      if (branchesError) {
        throw new RequestError(500, branchesError.message);
      }

      if (!branches?.length) {
        throw new RequestError(
          400,
          "The selected store has no active branches.",
        );
      }

      const { data: createdUser, error: creationError } =
        await service.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            account_type: "customer",
            organization_id: organizationId,
            full_name: fullName,
            phone,
          },
        });

      if (creationError) {
        if (
          /already registered|already been registered/i.test(
            creationError.message,
          )
        ) {
          throw new RequestError(
            409,
            "This email is already registered. Sign in instead.",
          );
        }

        if (
          /Database error (creating|saving) new user/i.test(
            creationError.message,
          )
        ) {
          throw new RequestError(
            400,
            `The customer database trigger failed: ${creationError.message}. Apply the customer-account migrations, including 202611260002_customer_signup_repair.sql, to the SMS project.`,
          );
        }

        throw new RequestError(400, creationError.message);
      }

      if (!createdUser.user) {
        throw new RequestError(
          500,
          "Supabase created no customer account.",
        );
      }

      const { data: customer, error: customerError } = await service
        .from("customers")
        .select("id, organization_id")
        .eq("auth_user_id", createdUser.user.id)
        .maybeSingle();

      if (
        customerError ||
        !customer ||
        customer.organization_id !== organizationId
      ) {
        const { error: cleanupError } =
          await service.auth.admin.deleteUser(createdUser.user.id);

        const cause =
          customerError?.message ||
          "The customer trigger did not create a matching customer profile.";

        throw new RequestError(
          500,
          cleanupError
            ? `${cause} Auth account cleanup failed: ${cleanupError.message}`
            : cause,
        );
      }

      const { error: branchUpdateError } = await service
        .from("customers")
        .update({ branch_id: branchId })
        .eq("id", customer.id)
        .eq("organization_id", organizationId);
      if (branchUpdateError) {
        const { error: cleanupError } =
            await service.auth.admin.deleteUser(createdUser.user.id);
        throw new RequestError(
            500,
            cleanupError
              ? `Customer branch could not be saved: ${branchUpdateError.message}. Auth account cleanup failed: ${cleanupError.message}`
              : `Customer branch could not be saved: ${branchUpdateError.message}`,
        );
      }

      return json(request, 200, { success: true });
    }

    // All staff-management operations require an authenticated administrator.
    const authorization = request.headers.get("Authorization");
    const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

    if (!token) {
      throw new RequestError(
        401,
        "Sign in to manage team members.",
      );
    }

    const callerClient = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: { user },
      error: authError,
    } = await callerClient.auth.getUser(token);

    if (authError || !user) {
      throw new RequestError(
        401,
        "Your session is invalid or has expired.",
      );
    }

    const { data: callerProfile, error: profileError } =
      await service
        .from("profiles")
        .select("organization_id, role")
        .eq("id", user.id)
        .maybeSingle();

    if (profileError) {
      throw new RequestError(500, profileError.message);
    }

    if (!callerProfile || callerProfile.role !== "admin") {
      throw new RequestError(
        403,
        "Only an administrator can manage team members.",
      );
    }

    // Customer account management.
    if (body.action === "create-customer") {
      const fullName = requiredText(body.fullName, "Full name", 160);
      const email = requiredText(body.email, "Email address", 254).toLowerCase();
      const password = typeof body.password === "string" ? body.password : "";

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new RequestError(400, "Enter a valid email address.");
      }
      if (password.length < 8) {
        throw new RequestError(400, "Use at least 8 characters for the password.");
      }

      const branchId = await validateBranch(
        service,
        body.branchId,
        callerProfile.organization_id,
      );

      const phone = typeof body.phone === "string" ? body.phone.trim() : "";
      if (phone.length > 40) {
        throw new RequestError(400, "Phone number must be no more than 40 characters.");
      }

      const { data: createdUser, error: creationError } =
        await service.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            account_type: "customer",
            organization_id: callerProfile.organization_id,
            full_name: fullName,
            phone,
          },
        });

      if (creationError) {
        throw new RequestError(
          /already registered|already been registered/i.test(creationError.message)
            ? 409
            : 400,
          /already registered|already been registered/i.test(creationError.message)
            ? "This email is already registered."
            : creationError.message,
        );
      }

      if (!createdUser.user) {
        throw new RequestError(500, "Supabase created no customer account.");
      }

      const { data: customer, error: customerError } = await service
        .from("customers")
        .select("id")
        .eq("auth_user_id", createdUser.user.id)
        .maybeSingle();

      if (customerError || !customer) {
        await service.auth.admin.deleteUser(createdUser.user.id);
        throw new RequestError(
          500,
          customerError?.message ||
            "The customer trigger did not create a matching customer profile.",
        );
      }

      if (branchId) {
        const { error: branchUpdateError } = await service
          .from("customers")
          .update({ branch_id: branchId })
          .eq("id", customer.id)
          .eq("organization_id", callerProfile.organization_id);
        if (branchUpdateError) {
          throw new RequestError(500, branchUpdateError.message);
        }
      }

      return json(request, 200, { success: true, customerId: customer.id });
    }

    if (body.action === "update-customer") {
      if (typeof body.customerId !== "string" || !uuidPattern.test(body.customerId)) {
        throw new RequestError(400, "Choose a valid customer.");
      }

      const fullName = requiredText(body.fullName, "Full name", 160);
      const email = requiredText(body.email, "Email address", 254).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new RequestError(400, "Enter a valid email address.");
      }

      const phone = typeof body.phone === "string" ? body.phone.trim() : "";
      if (phone.length > 40) {
        throw new RequestError(400, "Phone number must be no more than 40 characters.");
      }
      const address = typeof body.address === "string" ? body.address.trim() : "";
      const branchId = await validateBranch(
        service,
        body.branchId,
        callerProfile.organization_id,
      );

      const { data: customer, error: customerLookupError } = await service
        .from("customers")
        .select("id, auth_user_id")
        .eq("id", body.customerId)
        .eq("organization_id", callerProfile.organization_id)
        .maybeSingle();

      if (customerLookupError) {
        throw new RequestError(500, customerLookupError.message);
      }
      if (!customer) {
        throw new RequestError(404, "That customer is not in your organization.");
      }

      const { error: customerUpdateError } = await service
        .from("customers")
        .update({
          name: fullName,
          email,
          phone: phone || null,
          address: address || null,
          branch_id: branchId,
        })
        .eq("id", customer.id)
        .eq("organization_id", callerProfile.organization_id);

      if (customerUpdateError) {
        throw new RequestError(500, customerUpdateError.message);
      }

      if (customer.auth_user_id) {
        const { error: authUpdateError } =
          await service.auth.admin.updateUserById(customer.auth_user_id, {
            email,
            user_metadata: {
              account_type: "customer",
              organization_id: callerProfile.organization_id,
              full_name: fullName,
              phone,
            },
          });
        if (authUpdateError) {
          throw new RequestError(500, authUpdateError.message);
        }
      }

      return json(request, 200, { success: true });
    }

    if (body.action === "delete-customer") {
      if (typeof body.customerId !== "string" || !uuidPattern.test(body.customerId)) {
        throw new RequestError(400, "Choose a valid customer.");
      }

      const { data: customer, error: customerLookupError } = await service
        .from("customers")
        .select("id, auth_user_id")
        .eq("id", body.customerId)
        .eq("organization_id", callerProfile.organization_id)
        .maybeSingle();

      if (customerLookupError) {
        throw new RequestError(500, customerLookupError.message);
      }
      if (!customer) {
        throw new RequestError(404, "That customer is not in your organization.");
      }

      if (customer.auth_user_id) {
        const { error: authDeleteError } =
          await service.auth.admin.deleteUser(customer.auth_user_id);
        if (authDeleteError) {
          throw new RequestError(500, authDeleteError.message);
        }
      } else {
        const { error: customerDeleteError } = await service
          .from("customers")
          .delete()
          .eq("id", customer.id)
          .eq("organization_id", callerProfile.organization_id);
        if (customerDeleteError) {
          throw new RequestError(500, customerDeleteError.message);
        }
      }

      return json(request, 200, { success: true });
    }

    // List team members.
    if (body.action === "list") {
      const { data: members, error: membersError } =
        await service
          .from("profiles")
          .select("id, full_name, email, role, branch_id")
          .eq("organization_id", callerProfile.organization_id)
          .order("full_name");

      if (membersError) {
        throw new RequestError(500, membersError.message);
      }

      const authUsers = new Map<
        string,
        { email_confirmed_at: string | null }
      >();

      for (let page = 1; ; page += 1) {
        const { data, error } =
          await service.auth.admin.listUsers({
            page,
            perPage: 1000,
          });

        if (error) {
          throw new RequestError(500, error.message);
        }

        for (const authUser of data.users) {
          authUsers.set(authUser.id, {
            email_confirmed_at:
              authUser.email_confirmed_at || null,
          });
        }

        if (data.users.length < 1000) break;
      }

      return json(request, 200, {
        team: ((members || []) as TeamProfile[]).map((member) => ({
          ...member,
          status: authUsers.get(member.id)?.email_confirmed_at
            ? "active"
            : "invited",
        })),
      });
    }

    // Invite a staff member.
    if (body.action === "invite") {
      const fullName = requiredText(
        body.fullName,
        "Full name",
        120,
      );

      const email = requiredText(
        body.email,
        "Email address",
        254,
      ).toLowerCase();

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new RequestError(400, "Enter a valid email address.");
      }

      const password =
        typeof body.password === "string" ? body.password : "";

      if (password.length < 8) {
        throw new RequestError(
          400,
          "Use at least 8 characters for the staff password.",
        );
      }

      const role = parseRole(body.role);

      const branchId = await validateBranch(
        service,
        body.branchId,
        callerProfile.organization_id,
      );

      if (role !== "admin" && !branchId) {
        throw new RequestError(
          400,
          "Assign a branch before inviting this team member.",
        );
      }

      const invitationToken = crypto.randomUUID();

      const { error: inviteInsertError } = await service
        .from("team_invites")
        .insert({
          email,
          invitation_token: invitationToken,
          organization_id: callerProfile.organization_id,
          branch_id: branchId,
          full_name: fullName,
          role,
        });

      if (inviteInsertError) {
        throw new RequestError(
          409,
          `Could not prepare the staff invitation: ${inviteInsertError.message}`,
        );
      }

      const { data: createdUser, error: creationError } =
        await service.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: fullName,
            team_invite_token: invitationToken,
            staff_password_set: true,
          },
        });

      if (creationError) {
        const inviteCleanupError =
          await deletePendingInvite(service, email);

        const message =
          /Database error creating new user|trigger failed|User accounts must be created through/i.test(
            creationError.message,
          )
            ? `The database rejected the staff invitation: ${creationError.message}. Confirm migrations 202611200001_team_invitations.sql and 202611270001_staff_invitation_trigger_lockdown.sql are applied.`
            : creationError.message;

        throw new RequestError(
          400,
          inviteCleanupError
            ? `${message} Pending invitation cleanup failed: ${inviteCleanupError}`
            : message,
        );
      }

      if (!createdUser.user) {
        const inviteCleanupError =
          await deletePendingInvite(service, email);

        throw new RequestError(
          500,
          inviteCleanupError
            ? `Supabase created no user record. Pending invitation cleanup failed: ${inviteCleanupError}`
            : "Supabase created no user record.",
        );
      }

      const { data: profile, error: profileLookupError } =
        await service
          .from("profiles")
          .select("id")
          .eq("id", createdUser.user.id)
          .maybeSingle();

      if (profileLookupError) {
        const { error: accountCleanupError } =
          await service.auth.admin.deleteUser(createdUser.user.id);

        const inviteCleanupError =
          await deletePendingInvite(service, email);

        const cleanupErrors = [
          accountCleanupError?.message
            ? `Account deletion failed: ${accountCleanupError.message}`
            : "",
          inviteCleanupError
            ? `Invitation cleanup failed: ${inviteCleanupError}`
            : "",
        ].filter(Boolean).join(" ");

        throw new RequestError(
          500,
          `The auth account's profile could not be verified: ${profileLookupError.message}. ${cleanupErrors}`,
        );
      }

      if (!profile) {
        const { error: profileInsertError } = await service
          .from("profiles")
          .insert({
            id: createdUser.user.id,
            organization_id: callerProfile.organization_id,
            branch_id: branchId,
            full_name: fullName,
            email,
            role,
          });

        if (profileInsertError) {
          const { error: accountCleanupError } =
            await service.auth.admin.deleteUser(createdUser.user.id);

          const inviteCleanupError =
            await deletePendingInvite(service, email);

          const cleanupErrors = [
            accountCleanupError?.message
              ? `Account deletion failed: ${accountCleanupError.message}`
              : "",
            inviteCleanupError
              ? `Invitation cleanup failed: ${inviteCleanupError}`
              : "",
          ].filter(Boolean).join(" ");

          throw new RequestError(
            400,
            `The team profile could not be saved: ${profileInsertError.message}. ${cleanupErrors}`,
          );
        }
      }

      const inviteCleanupError =
        await deletePendingInvite(service, email);

      if (inviteCleanupError) {
        const { error: accountCleanupError } =
          await service.auth.admin.deleteUser(createdUser.user.id);

        throw new RequestError(
          500,
          accountCleanupError
            ? `The staff account was created but the pending invitation could not be removed: ${inviteCleanupError}. Account cleanup failed: ${accountCleanupError.message}`
            : `The pending invitation could not be removed: ${inviteCleanupError}. The newly created account was rolled back.`,
        );
      }

      return json(request, 200, { success: true });
    }

    // Assign a branch.
    if (body.action === "assign-branch") {
      const member = await requireMember(
        service,
        body.userId,
        callerProfile.organization_id,
      );

      const branchId = await validateBranch(
        service,
        body.branchId,
        callerProfile.organization_id,
      );

      if (member.role !== "admin" && !branchId) {
        throw new RequestError(
          400,
          "A team member must have an assigned branch.",
        );
      }

      const { error } = await service
        .from("profiles")
        .update({ branch_id: branchId })
        .eq("id", member.id)
        .eq("organization_id", callerProfile.organization_id);

      if (error) {
        throw new RequestError(500, error.message);
      }

      return json(request, 200, { success: true });
    }

    // Update a team member.
    if (body.action === "update") {
      const member = await requireMember(
        service,
        body.userId,
        callerProfile.organization_id,
      );

      const fullName = requiredText(
        body.fullName,
        "Full name",
        120,
      );

      const role = parseRole(body.role);

      if (member.id === user.id && role !== "admin") {
        throw new RequestError(
          400,
          "You cannot remove your own administrator access.",
        );
      }

      if (member.role === "admin" && role !== "admin") {
        await ensureAnotherAdmin(
          service,
          callerProfile.organization_id,
        );
      }

      const branchId = await validateBranch(
        service,
        body.branchId,
        callerProfile.organization_id,
      );

      if (role !== "admin" && !branchId) {
        throw new RequestError(
          400,
          "Assign a branch before saving this team member.",
        );
      }

      const { error } = await service
        .from("profiles")
        .update({
          full_name: fullName,
          role,
          branch_id: branchId,
        })
        .eq("id", member.id)
        .eq("organization_id", callerProfile.organization_id);

      if (error) {
        throw new RequestError(500, error.message);
      }

      return json(request, 200, { success: true });
    }

    // Remove a team member.
    if (body.action === "remove") {
      const member = await requireMember(
        service,
        body.userId,
        callerProfile.organization_id,
      );

      if (member.id === user.id) {
        throw new RequestError(
          400,
          "You cannot remove your own account.",
        );
      }

      if (member.role === "admin") {
        await ensureAnotherAdmin(
          service,
          callerProfile.organization_id,
        );
      }

      const { error } = await service.auth.admin.deleteUser(member.id);

      if (error) {
        throw new RequestError(500, error.message);
      }

      return json(request, 200, { success: true });
    }

    throw new RequestError(
      400,
      "Choose a supported team management action.",
    );
  } catch (error) {
    const status =
      error instanceof RequestError ? error.status : 500;

    console.error("Team management request failed:", error);

    return json(request, status, {
      error: error instanceof Error
        ? error.message
        : "The request failed.",
    });
  }
});
