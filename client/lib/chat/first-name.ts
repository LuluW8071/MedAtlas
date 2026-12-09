export function firstNameFromEmail(email: string | null | undefined): string | undefined {
  const word = email?.split("@")[0]?.split(/[._\-+]/)[0] ?? "";
  if (!/^[a-z]+$/i.test(word)) return undefined;
  return word[0].toUpperCase() + word.slice(1).toLowerCase();
}
