#!/bin/sh
# Prints the version to build, or stops. release-version.sh TAG [VERSION]
# A tag is v + the version in the Xcode project, with an optional ending: v1.0, v1.0-beta.2, v1.0-fix.1.
# No tag: VERSION, else the project's. The same rules as Marble Horde's.
tag=$1 asked=$2
project=$(sed -n 's/.*MARKETING_VERSION = \(.*\);/\1/p' "$(dirname "$0")/../ios/App/App.xcodeproj/project.pbxproj" | sort -u)
stop() { echo "$1" >&2; exit 1; }
[ "$(echo "$project" | wc -l)" -eq 1 ] || stop "The Xcode project has more than one version: $(echo $project)"
version=${asked:-$project}
echo "$version" | grep -Eq '^[0-9]+(\.[0-9]+){0,2}$' || stop "Not a version: $version"
if [ -n "$tag" ]; then
  echo "$tag" | grep -Eq '^v[0-9]+(\.[0-9]+){0,2}(-[a-z]+\.[0-9]+)?$' || stop "Not a release tag: $tag (use v1.0, v1.0-beta.1 or v1.0-fix.1)"
  named=${tag#v}; named=${named%%-*}
  [ "$named" = "$version" ] || stop "Tag $tag doesn't match version $version"
fi
echo "$version"
