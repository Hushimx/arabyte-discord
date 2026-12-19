/**
 * Message templates the admins write in the dashboard.
 *
 *   {user}      mention of the member          {username}  their display name
 *   {server}    server name                    {count}     member count
 *   {level}     new level (level-up only)
 */
export type TemplateVars = Partial<Record<"user" | "username" | "server" | "count" | "level", string | number>>;

export const TEMPLATE_HELP =
  "{user} mention · {username} name · {server} server name · {count} member count · {level} level";

export function renderTemplate(template: string, vars: TemplateVars): string {
  return template.replace(/\{(user|username|server|count|level)\}/g, (match, key: keyof TemplateVars) => {
    const value = vars[key];
    return value === undefined ? match : String(value);
  });
}

export const DEFAULT_WELCOME_MESSAGE =
  "أهلاً وسهلاً {user}! Welcome to **{server}**, you're member **#{count}**.";
export const DEFAULT_FAREWELL_MESSAGE = "**{username}** left the server. We're {count} now.";
export const DEFAULT_LEVEL_UP_MESSAGE = "GG {user}, you just reached **chat level {level}**!";
export const DEFAULT_VOICE_LEVEL_UP_MESSAGE = "🎙️ {user} just reached **voice level {level}**!";
