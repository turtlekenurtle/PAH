#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

die() { printf 'public-export: %s\n' "$*" >&2; exit 1; }

repo_root=$(git rev-parse --show-toplevel) || die 'not inside a Git work tree'
repo_root=$(realpath -e -- "$repo_root")
source_ref=${1:-HEAD}
destination=${2:-"$HOME/.local/share/pah-public-release/pah-3.9.1-candidate"}
destination=$(realpath -m -- "$destination")
case "$destination" in
  "$repo_root"|"$repo_root"/*) die 'destination must be outside the source repository' ;;
esac
[[ ! -e $destination && ! -L $destination ]] || die 'destination already exists; refusing to overwrite it'
git -C "$repo_root" rev-parse --verify "$source_ref^{commit}" >/dev/null || die 'source ref is not a commit'
source_commit=$(git -C "$repo_root" rev-parse "$source_ref^{commit}")
allowlist="$repo_root/PUBLIC-EXPORT.allowlist"
[[ -f $allowlist && ! -L $allowlist ]] || die 'allowlist is missing or unsafe'
git -C "$repo_root" cat-file -e "$source_commit:PUBLIC-EXPORT.allowlist" || die 'allowlist is absent from source commit'

mapfile -t entries < <(git -C "$repo_root" show "$source_commit:PUBLIC-EXPORT.allowlist" |
  sed -e '/^[[:space:]]*#/d' -e '/^[[:space:]]*$/d')
(( ${#entries[@]} > 0 )) || die 'allowlist is empty'
declare -A seen=()
for entry in "${entries[@]}"; do
  [[ $entry =~ ^[A-Za-z0-9._/-]+$ && $entry != /* && $entry != *'..'* ]] || die 'unsafe path in committed allowlist'
  [[ -z ${seen[$entry]+x} ]] || die "duplicate allowlist path: $entry"
  seen[$entry]=1
  tree_line=$(git -C "$repo_root" ls-tree "$source_commit" -- "$entry")
  [[ -n $tree_line ]] || die "allowlisted file is absent from source commit: $entry"
  mode=${tree_line%% *}
  [[ $mode == 100644 || $mode == 100755 ]] || die "allowlisted path is not a regular file: $entry"
done

parent=${destination%/*}
mkdir -p -- "$parent" || die 'cannot create destination parent'
stage=$(mktemp -d -- "$destination.tmp.XXXXXXXX") || die 'cannot create private staging directory'
chmod 0700 -- "$stage"
cleanup() { [[ -z ${stage:-} || ! -d $stage ]] || rm -rf -- "$stage"; }
trap cleanup EXIT INT TERM

git -C "$repo_root" archive --format=tar "$source_commit" -- "${entries[@]}" |
  tar --extract --file=- --directory="$stage" --no-same-owner --no-same-permissions ||
  die 'allowlisted archive extraction failed'

manifest="$stage/PUBLIC-EXPORT-MANIFEST.txt"
{
  printf 'source_commit=%s\n' "$source_commit"
  printf 'allowlist_sha256=%s\n' "$(git -C "$repo_root" show "$source_commit:PUBLIC-EXPORT.allowlist" | sha256sum | awk '{print $1}')"
  printf '\nGit mode | blob | SHA-256 | path\n'
  for entry in "${entries[@]}"; do
    tree_line=$(git -C "$repo_root" ls-tree "$source_commit" -- "$entry")
    mode=${tree_line%% *}
    rest=${tree_line#*$'\t'}
    blob=$(git -C "$repo_root" rev-parse "$source_commit:$entry")
    digest=$(sha256sum -- "$stage/$entry" | awk '{print $1}')
    printf '%s | %s | %s | %s\n' "$mode" "$blob" "$digest" "$entry"
  done
} > "$manifest"

find "$stage" -type d -exec chmod 0700 -- {} +
find "$stage" -type f -exec chmod 0600 -- {} +
mv -T -- "$stage" "$destination" || die 'atomic candidate promotion failed'
stage=
trap - EXIT INT TERM
printf 'Public candidate created outside repository: %s\n' "$destination"
printf 'Manifest SHA-256: %s\n' "$(sha256sum -- "$destination/PUBLIC-EXPORT-MANIFEST.txt" | awk '{print $1}')"
printf 'Source commit: %s\n' "$source_commit"
