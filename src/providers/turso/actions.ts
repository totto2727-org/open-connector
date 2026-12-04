import type { ActionDefinition } from "../../core/types.ts";

import { s } from "../../core/json-schema.ts";
import { defineProviderAction } from "../../core/provider-definition.ts";

const service = "turso";

const resourceSchema = s.object(
  "A normalized Turso Platform API resource.",
  {
    slug: s.nonEmptyString("The resource slug when Turso returns one."),
    name: s.nonEmptyString("The resource name when Turso returns one."),
    type: s.nonEmptyString("The resource type when Turso returns one."),
    location: s.nonEmptyString("The location code when Turso returns one."),
    uuid: s.nonEmptyString("The UUID when Turso returns one."),
    group: s.nonEmptyString("The group name when Turso returns one."),
    hostname: s.nonEmptyString("The database hostname when Turso returns one."),
    code: s.nonEmptyString("The location code when Turso returns one."),
    raw: s.looseObject("The raw Turso resource object returned by the Platform API."),
  },
  { optional: ["slug", "name", "type", "location", "uuid", "group", "hostname", "code"] },
);
const organizationSlugSchema = s.nonEmptyString("The organization slug used in the Turso API path.");
const groupNameSchema = s.nonEmptyString("The Turso group name.");
const databaseNameSchema = s.nonEmptyString("The Turso database name.");

const organizationId = s.nonEmptyString("The Turso organization UUID from get_organization.");
const databaseTarget = { organizationSlug: organizationSlugSchema, name: databaseNameSchema };
const configuration = {
  sizeLimit: s.string({ description: "The size cap, for example 500mb." }),
  deleteProtection: s.boolean("Whether deletion protection is enabled."),
  blockReads: s.boolean("Whether reads are blocked."),
  blockWrites: s.boolean("Whether writes are blocked."),
  allowedIps: s.array("Allowed IP addresses and CIDR blocks. An empty list removes this restriction.", s.string()),
  allowedAwsVpcIds: s.array("Allowed AWS VPC endpoint IDs. An empty list removes this restriction.", s.string()),
};
const configurationOutput = s.actionOutput({
  configuration: s.looseObject("Database configuration fields returned by the Platform API."),
});
const recoveryPage = {
  organizationId,
  limit: s.integer({ description: "Maximum results per page." }),
  cursor: s.string({ description: "The nextCursor value from the previous page." }),
};
const nextCursor = s.string({ description: "The next page cursor when more results are available." });

export const tursoActions: ActionDefinition[] = [
  defineProviderAction(service, {
    name: "list_organizations",
    operationType: "read",
    description: "List organizations visible to the current Turso Platform API token.",
    requiredScopes: [],
    inputSchema: s.actionInput({}, [], "The input payload for listing Turso organizations."),
    outputSchema: s.actionOutput(
      { organizations: s.array("The organizations visible to the current API token.", resourceSchema) },
      "The organizations returned by the Turso Platform API.",
    ),
  }),
  defineProviderAction(service, {
    name: "get_organization",
    operationType: "read",
    description: "Retrieve one Turso organization by slug.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      { organizationSlug: organizationSlugSchema },
      ["organizationSlug"],
      "The input payload for retrieving one organization.",
    ),
    outputSchema: s.actionOutput(
      { organization: resourceSchema },
      "The organization returned by the Turso Platform API.",
    ),
  }),
  defineProviderAction(service, {
    name: "list_locations",
    operationType: "read",
    description: "List available Turso locations that can host groups.",
    requiredScopes: [],
    inputSchema: s.actionInput({}, [], "The input payload for listing Turso locations."),
    outputSchema: s.actionOutput(
      { locations: s.array("The available Turso locations.", resourceSchema) },
      "The locations returned by the Turso Platform API.",
    ),
  }),
  defineProviderAction(service, {
    name: "list_groups",
    operationType: "read",
    description: "List Turso groups for one organization.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      { organizationSlug: organizationSlugSchema },
      ["organizationSlug"],
      "The input payload for listing Turso groups.",
    ),
    outputSchema: s.actionOutput(
      { groups: s.array("The Turso groups belonging to the organization.", resourceSchema) },
      "The Turso groups returned for one organization.",
    ),
  }),
  defineProviderAction(service, {
    name: "get_group",
    operationType: "read",
    description: "Retrieve one Turso group by name within an organization.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      { organizationSlug: organizationSlugSchema, name: groupNameSchema },
      ["organizationSlug", "name"],
      "The input payload for retrieving one Turso group.",
    ),
    outputSchema: s.actionOutput({ group: resourceSchema }, "The Turso group returned by the Platform API."),
  }),
  defineProviderAction(service, {
    name: "create_group",
    operationType: "write",
    description: "Create a Turso group in one organization with a primary location.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        organizationSlug: organizationSlugSchema,
        name: groupNameSchema,
        location: s.nonEmptyString("The primary Turso location code for the group."),
        extensions: s.anyOf("The extensions to enable for new databases in the group.", [
          s.stringEnum("Enable every supported extension.", ["all"]),
          s.stringArray("The explicit extension names to enable for new databases in the group.", {
            minItems: 1,
            itemDescription: "One Turso extension name.",
          }),
        ]),
      },
      ["organizationSlug", "name", "location"],
      "The input payload for creating a Turso group.",
    ),
    outputSchema: s.actionOutput({ group: resourceSchema }, "The newly created Turso group."),
  }),
  defineProviderAction(service, {
    name: "list_databases",
    operationType: "read",
    description: "List Turso databases for one organization.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        organizationSlug: organizationSlugSchema,
        group: s.string({ description: "Only list databases in this group." }),
      },
      ["organizationSlug"],
      "The input payload for listing Turso databases.",
    ),
    outputSchema: s.actionOutput(
      { databases: s.array("The Turso databases belonging to the organization.", resourceSchema) },
      "The Turso databases returned for one organization.",
    ),
  }),
  defineProviderAction(service, {
    name: "get_database",
    operationType: "read",
    description: "Retrieve one Turso database by name within an organization.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      { organizationSlug: organizationSlugSchema, name: databaseNameSchema },
      ["organizationSlug", "name"],
      "The input payload for retrieving one Turso database.",
    ),
    outputSchema: s.actionOutput({ database: resourceSchema }, "The Turso database returned by the Platform API."),
  }),
  defineProviderAction(service, {
    name: "create_database",
    operationType: "write",
    description: "Create a Turso database in one organization and group.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        organizationSlug: organizationSlugSchema,
        name: databaseNameSchema,
        group: s.nonEmptyString("The Turso group where the database should be created."),
        useTursoDb: s.boolean("Use the Turso database engine. Omit to use the Platform default."),
      },
      ["organizationSlug", "name", "group"],
      "The input payload for creating a Turso database.",
    ),
    outputSchema: s.actionOutput({ database: resourceSchema }, "The newly created Turso database."),
  }),
  defineProviderAction(service, {
    name: "delete_database",
    operationType: "destructive",
    description: "Delete a Turso database from one organization.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      { organizationSlug: organizationSlugSchema, name: databaseNameSchema },
      ["organizationSlug", "name"],
      "The input payload for deleting one Turso database.",
    ),
    outputSchema: s.actionOutput(
      { deleted: s.boolean("Whether the connector finished the delete request successfully.") },
      "The normalized delete result returned by the connector.",
    ),
  }),
  defineProviderAction(service, {
    name: "create_branch",
    operationType: "write",
    description: "Create a separate database from an existing database, optionally at a point in time.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        organizationSlug: organizationSlugSchema,
        name: s.string({ description: "The name for the new branch." }),
        group: s.string({ description: "The destination group." }),
        source: s.string({ description: "The source database name." }),
        timestamp: s.string({ description: "The ISO 8601 recovery point in the source database's backup window." }),
      },
      ["organizationSlug", "name", "group", "source"],
    ),
    outputSchema: s.actionOutput({ database: resourceSchema }),
  }),
  defineProviderAction(service, {
    name: "list_branches",
    operationType: "read",
    description: "List directly branched databases using the parent's UUID.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        organizationSlug: organizationSlugSchema,
        parentId: s.string({ description: "The source database UUID returned as DbId by Turso." }),
      },
      ["organizationSlug", "parentId"],
    ),
    outputSchema: s.actionOutput({ databases: s.array("The database branches.", resourceSchema) }),
  }),
  defineProviderAction(service, {
    name: "get_database_config",
    operationType: "read",
    description: "Retrieve a database's deletion protection, size limit and network access settings.",
    requiredScopes: [],
    inputSchema: s.actionInput(databaseTarget, ["organizationSlug", "name"]),
    outputSchema: configurationOutput,
  }),
  defineProviderAction(service, {
    name: "set_database_config",
    operationType: "write",
    description: "Update selected database configuration fields.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        ...databaseTarget,
        configuration: s.actionInput(configuration),
      },
      ["organizationSlug", "name", "configuration"],
    ),
    outputSchema: configurationOutput,
  }),
  defineProviderAction(service, {
    name: "database_analytics",
    operationType: "read",
    description: "Get the Platform API's top queries and row counts for a database.",
    requiredScopes: [],
    inputSchema: s.actionInput(databaseTarget, ["organizationSlug", "name"]),
    outputSchema: s.actionOutput({
      topQueries: s.array(
        "Top queries and row counts returned by Turso.",
        s.object("One query statistic.", {
          query: s.string(),
          rows_read: s.integer(),
          rows_written: s.integer(),
        }),
      ),
    }),
  }),
  defineProviderAction(service, {
    name: "list_deleted_databases",
    operationType: "read",
    description: "List recently deleted databases that are eligible for recovery.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        ...recoveryPage,
        search: s.string({ description: "Filter deleted databases by name." }),
      },
      ["organizationId"],
    ),
    outputSchema: s.actionOutput(
      {
        databases: s.array("Recoverable databases.", resourceSchema),
        nextCursor,
      },
      "A page of recoverable databases.",
      ["databases"],
    ),
  }),
  defineProviderAction(service, {
    name: "restore_database",
    operationType: "write",
    description: "Restore a recently deleted database by UUID, optionally under a new name.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        organizationId,
        databaseId: s.nonEmptyString("The deleted database UUID."),
        name: s.string({ description: "The optional new name for the restored database." }),
      },
      ["organizationId", "databaseId"],
    ),
    outputSchema: s.actionOutput({ database: resourceSchema }),
  }),
  defineProviderAction(service, {
    name: "list_deleted_groups",
    operationType: "read",
    description: "List recently deleted groups that are eligible for recovery.",
    requiredScopes: [],
    inputSchema: s.actionInput(recoveryPage, ["organizationId"]),
    outputSchema: s.actionOutput(
      {
        groups: s.array("Recoverable groups.", resourceSchema),
        nextCursor,
      },
      "A page of recoverable groups.",
      ["groups"],
    ),
  }),
  defineProviderAction(service, {
    name: "restore_group",
    operationType: "write",
    description: "Restore a deleted group and its databases and report individual database failures.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        organizationId,
        groupId: s.nonEmptyString("The deleted group UUID."),
      },
      ["organizationId", "groupId"],
    ),
    outputSchema: s.actionOutput({
      group: resourceSchema,
      databases: s.array("Databases restored with the group.", resourceSchema),
      failures: s.record("Errors keyed by database UUID.", s.string()),
    }),
  }),
  defineProviderAction(service, {
    name: "set_organization_restore_enabled",
    operationType: "write",
    description: "Set whether deleted groups and databases can be restored in the organization.",
    requiredScopes: [],
    inputSchema: s.actionInput(
      {
        organizationSlug: organizationSlugSchema,
        enabled: s.boolean("Whether recovery is enabled."),
      },
      ["organizationSlug", "enabled"],
    ),
    outputSchema: s.actionOutput({ organization: resourceSchema }),
  }),
];
