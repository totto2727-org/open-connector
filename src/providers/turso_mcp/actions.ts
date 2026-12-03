import type { ActionDefinition, ActionOperationType } from "../../core/types.ts";

import { s } from "../../core/json-schema.ts";
import { defineProviderAction } from "../../core/provider-definition.ts";

export const tursoMcpService = "turso_mcp";
export const tursoMcpEndpoint = "https://mcp.turso.ai/mcp";

interface TursoTool {
  name: string;
  operationType: ActionOperationType;
  description: string;
}

export const tursoMcpTools: readonly TursoTool[] = [
  {
    name: "list_databases",
    operationType: "read",
    description: "List databases visible to the current Turso organization or group grant.",
  },
  {
    name: "get_database",
    operationType: "read",
    description: "Inspect a Turso database, including its engine, connection information and access settings.",
  },
  {
    name: "create_database",
    operationType: "write",
    description: "Create a Turso Cloud database in an authorized group and choose its engine.",
  },
  { name: "delete_database", operationType: "destructive", description: "Delete a Turso Cloud database or branch." },
  {
    name: "create_branch",
    operationType: "write",
    description: "Create a branch from a Turso Cloud database, optionally at a point in time.",
  },
  { name: "list_branches", operationType: "read", description: "List branches of a Turso Cloud database." },
  {
    name: "set_database_config",
    operationType: "write",
    description: "Change database settings such as deletion protection, size limits or network allow rules.",
  },
  {
    name: "database_analytics",
    operationType: "read",
    description: "Retrieve Turso query analytics for a database and time window.",
  },
  { name: "read_database", operationType: "read", description: "Run a SELECT using Turso's read-only SQL tool." },
  {
    name: "write_database",
    operationType: "write",
    description: "Run an INSERT or UPDATE using Turso's data-write tool.",
  },
  {
    name: "delete_from_database",
    operationType: "destructive",
    description: "Delete rows using Turso's SQL delete tool.",
  },
  {
    name: "evolve_schema",
    operationType: "destructive",
    description: "Run a permitted DDL statement using Turso's schema-change tool.",
  },
  {
    name: "list_deleted_databases",
    operationType: "read",
    description: "List deleted databases eligible for recovery and return their restore identifiers.",
  },
  {
    name: "restore_database",
    operationType: "write",
    description: "Restore a deleted database by its recovery identifier.",
  },
  {
    name: "list_deleted_groups",
    operationType: "read",
    description: "List deleted groups eligible for recovery and return their restore identifiers.",
  },
  { name: "restore_group", operationType: "write", description: "Restore a deleted group and its eligible databases." },
  {
    name: "set_organization_restore_enabled",
    operationType: "write",
    description: "Toggle deleted database and group recovery for an authorized organization.",
  },
];

export const tursoMcpActions: ActionDefinition[] = [
  defineProviderAction(tursoMcpService, {
    name: "list_tools",
    operationType: "read",
    description: "Retrieve active Turso MCP tools and their argument schemas for the selected connection.",
    requiredScopes: [],
    inputSchema: s.actionInput({}, [], "No arguments are required."),
    outputSchema: s.actionOutput(
      {
        tools: s.array(
          "Tools exposed by Turso for this connection.",
          s.object(
            "A Turso MCP tool.",
            {
              name: s.nonEmptyString("The upstream tool name."),
              description: s.string({ description: "The current upstream tool description." }),
              inputSchema: s.looseObject("The current upstream JSON Schema for arguments."),
            },
            { optional: ["description"] },
          ),
        ),
      },
      "The hosted tool inventory for the active grant.",
    ),
  }),
  ...tursoMcpTools.map((tool) =>
    defineProviderAction(tursoMcpService, {
      ...tool,
      requiredScopes: [],
      inputSchema: s.looseObject(
        "Arguments for this Turso MCP tool. Use turso_mcp.list_tools to retrieve its current argument schema.",
      ),
      outputSchema: s.actionOutput(
        {
          result: s.looseObject("The MCP tool result, including any content and structuredContent returned by Turso."),
        },
        "The result returned by Turso MCP.",
      ),
    }),
  ),
];
