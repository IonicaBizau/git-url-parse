"use strict";

const gitUp = require("git-up");

// Path segments which come right after the repository name
const PATH_KEYWORDS = [
    "-", "blob", "tree", "commit", "commits", "issues", "pull", "pulls",
    "releases", "src", "raw", "edit"
];

/**
 * gitUrlParse
 * Parses a Git url.
 *
 * @name gitUrlParse
 * @function
 * @param {String} url The Git url to parse.
 * @param {Array} refs An array of strings representing the refs. This is
 *  helpful in the context of the URLs that contain branches with slashes.
 *  If user wants to identify the branch, he should pass all branch names
 *  of the project as part of refs parameter
 * @return {GitUrl} The `GitUrl` object containing:
 *
 *  - `protocols` (Array): An array with the url protocols (usually it has one element).
 *  - `port` (String): The domain port.
 *  - `resource` (String): The url domain (including subdomains).
 *  - `user` (String): The authentication user (usually for ssh urls).
 *  - `pathname` (String): The url pathname.
 *  - `hash` (String): The url hash.
 *  - `search` (String): The url querystring value.
 *  - `href` (String): The input url.
 *  - `protocol` (String): The git url protocol.
 *  - `token` (String): The oauth token (could appear in the https urls).
 *  - `source` (String): The Git provider (e.g. `"github.com"`).
 *  - `owner` (String): The repository owner.
 *  - `name` (String): The repository name.
 *  - `ref` (String): The repository ref (e.g., "master" or "dev"). For clone urls it is taken from the url hash (e.g. `owner/name#dev`).
 *  - `filepath` (String): A filepath relative to the repository root.
 *  - `filepathtype` (String): The type of filepath in the url ("blob" or "tree").
 *  - `full_name` (String): The owner and name values in the `owner/name` format.
 *  - `toString` (Function): A function to stringify the parsed url into another url type.
 *  - `getArchiveUrls` (Function): A function returning the archive (`tar.gz`, `zip`) urls (GitHub, GitLab and Bitbucket only).
 *  - `organization` (String): The organization the owner belongs to. This is CloudForge specific.
 *  - `git_suffix` (Boolean): Whether to add the `.git` suffix or not.
 *
 */
function gitUrlParse(url, refs) {
    refs = refs || []

    if (typeof url !== "string") {
        throw new Error("The url must be a string.");
    }

    if (!refs.every(item => typeof item === "string")) {
        throw new Error("The refs should contain only strings")
    }

    const shorthandRe = /^([a-z\d-]{1,39})\/([-\.\w]{1,100})(#.*)?$/i

    if (shorthandRe.test(url)) {
        url = `https://github.com/${url}`
    }

    let urlInfo = isLocalPath(url) ? parseLocalPath(url) : parseRemoteUrl(url)
      , sourceParts = urlInfo.resource.split(".")
      , splits = null
      ;

    urlInfo.toString = function (type) {
        return gitUrlParse.stringify(this, type);
    };

    urlInfo.getArchiveUrls = function (ref) {
        return gitUrlParse.getArchiveUrls(this, ref);
    };

    urlInfo.source = sourceParts.length > 2
                   ? sourceParts.slice(1 - sourceParts.length).join(".")
                   : urlInfo.source = urlInfo.resource
                   ;

    // Note: Some hosting services (e.g. Visual Studio Team Services) allow whitespace characters
    // in the repository and owner names so we decode the URL pieces to get the correct result
    // Each path segment is decoded separately, so encoded slashes (e.g. in
    // branch names like `chore%2Fupdate`) do not create new segments.
    urlInfo.git_suffix = /\.git$/.test(urlInfo.pathname);
    const pathSegments = urlInfo.pathname
        .replace(/(^\/)|(\/$)/g, "")
        .replace(/\.git$/, "")
        .split("/")
        .map(decodeURIComponent)
        ;
    urlInfo.name = pathSegments.join("/");
    urlInfo.owner = decodeURIComponent(urlInfo.user);

    switch (urlInfo.source) {
        case "git.cloudforge.com":
            urlInfo.owner = urlInfo.user;
            urlInfo.organization = sourceParts[0];
            urlInfo.source = "cloudforge.com";
            break;
        case "visualstudio.com":
            // Handle VSTS SSH URLs
            if (urlInfo.resource === "vs-ssh.visualstudio.com") {
                splits = pathSegments.slice();
                if (splits.length === 4) {
                  urlInfo.organization = splits[1];
                  urlInfo.owner = splits[2];
                  urlInfo.name = splits[3];
                  urlInfo.full_name = splits[2] + "/" + splits[3];
                }
                break;
            } else {
                splits = pathSegments.slice();
                // Old Azure DevOps domain format: https://<organization>.visualstudio.com/...
                if (sourceParts.length > 2) {
                    urlInfo.organization = sourceParts[0];
                }
                if (splits.length === 2) {
                    urlInfo.owner = splits[1];
                    urlInfo.name = splits[1];
                    urlInfo.full_name = "_git/" + urlInfo.name;
                } else if (splits.length === 3) {
                  urlInfo.name = splits[2];
                  if (splits[0] === "DefaultCollection") {
                    urlInfo.owner = splits[2];
                    urlInfo.organization = splits[0];
                    urlInfo.full_name = urlInfo.organization + "/_git/" + urlInfo.name;
                  } else {
                    urlInfo.owner = splits[0];
                    urlInfo.full_name = urlInfo.owner + "/_git/" + urlInfo.name;
                  }
                } else if (splits.length === 4) {
                  urlInfo.organization = splits[0];
                  urlInfo.owner = splits[1];
                  urlInfo.name = splits[3];
                  urlInfo.full_name = urlInfo.organization + "/" + urlInfo.owner + "/_git/" + urlInfo.name;
                }
                break;
            }

        // Azure DevOps (formerly Visual Studio Team Services)
        case "dev.azure.com":
        case "azure.com":
            if (urlInfo.resource === "ssh.dev.azure.com") {
              splits = pathSegments.slice();
              if (splits.length === 4) {
                urlInfo.organization = splits[1];
                urlInfo.owner = splits[2];
                urlInfo.name = splits[3];
              }
              break;
            } else {
              splits = pathSegments.slice();
              if (splits.length === 5) {
                  urlInfo.organization = splits[0];
                  urlInfo.owner = splits[1];
                  urlInfo.name = splits[4];
                  urlInfo.full_name = "_git/" + urlInfo.name;
              } else if (splits.length === 3) {
                urlInfo.name = splits[2];
                if (splits[0] === "DefaultCollection") {
                  urlInfo.owner =  splits[2];
                  urlInfo.organization = splits[0];
                  urlInfo.full_name = urlInfo.organization + "/_git/" + urlInfo.name;
                } else {
                  urlInfo.owner = splits[0];
                  urlInfo.full_name = urlInfo.owner + "/_git/" + urlInfo.name;
                }
              } else if (splits.length === 4) {
                urlInfo.organization = splits[0];
                urlInfo.owner = splits[1];
                urlInfo.name = splits[3];
                urlInfo.full_name = urlInfo.organization + "/" + urlInfo.owner + "/_git/" + urlInfo.name;
              }
              if(urlInfo.query && urlInfo.query["path"]) {
                urlInfo.filepath = urlInfo.query["path"].replace(/^\/+/g, ""); // Strip leading slash (/)
              }
              if(urlInfo.query && urlInfo.query["version"]) {  // version=GB<branch>
                urlInfo.ref = urlInfo.query["version"].replace(/^GB/, ""); // remove GB
              }
              break;
            }
        default:
            splits = pathSegments.slice();
            let nameIndex = splits.length - 1;
            if (splits.length >= 2) {
                // The repository name is the segment right before the first
                // known keyword (e.g. `blob`, `tree`, `issues`), so the same
                // keywords appearing later in the path (in a ref or a file
                // path) do not affect the result.
                const keywordIndex = splits.findIndex((segment, index) => index >= 2 && PATH_KEYWORDS.indexOf(segment) >= 0);
                if (keywordIndex > 0) {
                    nameIndex = keywordIndex - 1;
                }

                urlInfo.owner = splits.slice(0, nameIndex).join("/");
                urlInfo.name = splits[nameIndex];
            }

            urlInfo.ref = "";
            urlInfo.filepathtype = "";
            urlInfo.filepath = "";
            const offsetNameIndex = splits.length > nameIndex && splits[nameIndex+1] === "-" ? nameIndex + 1 : nameIndex;

            if ((splits.length > offsetNameIndex + 2) && (["raw", "src", "blob", "tree", "edit"].indexOf(splits[offsetNameIndex + 1]) >= 0)) {
                urlInfo.filepathtype = splits[offsetNameIndex + 1];
                urlInfo.ref = splits[offsetNameIndex + 2];
                if (splits.length > offsetNameIndex + 3) {
                    urlInfo.filepath = splits.slice(offsetNameIndex + 3).join("/");
                }
            } else if (splits.length > offsetNameIndex + 2 && splits[offsetNameIndex + 1] === "commit") {
                urlInfo.commit = splits[offsetNameIndex + 2];
            } else if (splits.length > offsetNameIndex + 2 && splits[offsetNameIndex + 1] === "commits") {
                urlInfo.ref = splits[offsetNameIndex + 2];
            } else if (splits.length === nameIndex + 1 && urlInfo.hash) {
                // Clone urls may specify the ref in the hash (e.g. `owner/name.git#dev`)
                urlInfo.ref = decodeURIComponent(urlInfo.hash);
            }
            urlInfo.organization = urlInfo.owner;
            break;
    }

    if (!urlInfo.full_name) {
        urlInfo.full_name = urlInfo.owner;
        if (urlInfo.name) {
            urlInfo.full_name && (urlInfo.full_name += "/");
            urlInfo.full_name += urlInfo.name;
        }
    }
    // Bitbucket Server
    if(urlInfo.owner.startsWith("scm/")) {
        urlInfo.source = "bitbucket-server";
        urlInfo.owner = urlInfo.owner.replace("scm/","");
        urlInfo.organization = urlInfo.owner;
        urlInfo.full_name = `${urlInfo.owner}/${urlInfo.name}`
    }

    const bitbucket = /(projects|users)\/(.*?)\/repos\/(.*?)((\/.*$)|$)/
    const matches = bitbucket.exec(urlInfo.pathname)
    if(matches != null) {
        urlInfo.source = "bitbucket-server";
        if (matches[1] === "users") {
            urlInfo.owner = "~" + matches[2];
        } else {
            urlInfo.owner = matches[2];
        }

        urlInfo.organization = urlInfo.owner;
        urlInfo.name = matches[3];

        splits = matches[4].split("/");
        if(splits.length > 1) {
          if(["raw","browse"].indexOf(splits[1]) >= 0) {
            urlInfo.filepathtype = splits[1];
            if (splits.length > 2) {
              urlInfo.filepath = splits.slice(2).join("/");
            }
          } else if(splits[1] === "commits" && splits.length > 2) {
            urlInfo.commit = splits[2];
          }
        }
        urlInfo.full_name = `${urlInfo.owner}/${urlInfo.name}`

        if(urlInfo.query.at) {
            urlInfo.ref = urlInfo.query.at;
        } else {
            urlInfo.ref = "";
        }
    }

    if (refs.length !== 0 && urlInfo.ref) {
        const matchedRef = findLongestMatchingSubstring(urlInfo.href, refs);
        if (matchedRef) {
            urlInfo.ref = matchedRef;
            urlInfo.filepath = urlInfo.href.split(matchedRef + "/")[1];
        }
    }

    return urlInfo;
}

/**
 * stringify
 * Stringifies a `GitUrl` object.
 *
 * @name stringify
 * @function
 * @param {GitUrl} obj The parsed Git url object.
 * @param {String} type The type of the stringified url (default `obj.protocol`).
 * @return {String} The stringified url.
 */
gitUrlParse.stringify = function (obj, type) {
    type = type || ((obj.protocols && obj.protocols.length) ? obj.protocols.join("+") : obj.protocol);
    const port = obj.port ? `:${obj.port}` : "";
    const user = obj.user || "git";
    const maybeGitSuffix = obj.git_suffix ? ".git" : ""
    switch (type) {
        case "ssh":
            if (port)
                return `ssh://${user}@${obj.resource}${port}/${obj.full_name}${maybeGitSuffix}`;
            else
                return `${user}@${obj.resource}:${obj.full_name}${maybeGitSuffix}`;
        case "git+ssh":
        case "ssh+git":
        case "ftp":
        case "ftps":
            return `${type}://${user}@${obj.resource}${port}/${obj.full_name}${maybeGitSuffix}`;
        case "http":
        case "https":
            const auth = obj.token
              ? buildToken(obj) : obj.user && (obj.protocols.includes("http") || obj.protocols.includes("https"))
                ? `${obj.user}@` : "";
            return `${type}://${auth}${obj.resource}${port}/${buildPath(obj)}${maybeGitSuffix}`;
        default:
            return obj.href;
    }
};

/**
 * getArchiveUrls
 * Builds the archive urls of a repository (GitHub, GitLab and Bitbucket).
 *
 * @name getArchiveUrls
 * @function
 * @param {GitUrl} obj The parsed Git url object.
 * @param {String} ref The ref to archive (default: `obj.ref` or `"HEAD"`).
 * @return {Object|null} An object containing the `tar.gz` and `zip` urls, or
 * `null` if the git provider is not supported.
 */
gitUrlParse.getArchiveUrls = function (obj, ref) {
    ref = ref || obj.ref || "HEAD";
    const encodedRef = ref.split("/").map(encodeURIComponent).join("/");
    const base = `https://${obj.resource}/${buildPath(obj)}`;
    let build = null;
    switch (obj.resource) {
        case "github.com":
            build = ext => `${base}/archive/${encodedRef}.${ext}`;
            break;
        case "gitlab.com":
            build = ext => `${base}/-/archive/${encodedRef}/${encodeURIComponent(obj.name + "-" + ref.replace(/\//g, "-"))}.${ext}`;
            break;
        case "bitbucket.org":
            build = ext => `${base}/get/${encodedRef}.${ext}`;
            break;
        default:
            return null;
    }
    return {
        "tar.gz": build("tar.gz"),
        "zip": build("zip")
    };
};

/*!
 * isLocalPath
 * Checks if the input is a local path (e.g. `/tmp/repo`, `./repo`, `../repo`, `~/repo`).
 *
 * @name isLocalPath
 * @function
 * @param {String} url The input url.
 * @return {Boolean} `true` if the input is a local path.
 */
function isLocalPath(url) {
    return /^(\/|\.{1,2}(\/|$)|~(\/|$))/.test(url);
}

/*!
 * parseLocalPath
 * Builds the url information object of a local path.
 *
 * @name parseLocalPath
 * @function
 * @param {String} path The local path.
 * @return {Object} The url information object (same fields as `git-up`).
 */
function parseLocalPath(path) {
    return {
        protocols: ["file"]
      , protocol: "file"
      , port: ""
      , resource: ""
      , host: ""
      , user: ""
      , password: ""
      , pathname: path
      , hash: ""
      , search: ""
      , href: path
      , query: {}
      , parse_failed: false
      , token: ""
    };
}

/*!
 * parseRemoteUrl
 * Parses the url using `git-up`. Some URL implementations (e.g. older
 * browsers) do not parse the host of urls with non-special protocols (such
 * as `ssh://` or `git+https://`), so these are parsed again with the `https`
 * protocol and the original protocols are restored.
 *
 * @name parseRemoteUrl
 * @function
 * @param {String} url The input url.
 * @return {Object} The url information object.
 */
function parseRemoteUrl(url) {
    const urlInfo = gitUp(url);
    const match = /^([a-z][a-z\d+.-]*):\/\/([^\/?#]+)/i.exec(url);
    if (urlInfo.resource || !match || match[1].toLowerCase() === "file") {
        return urlInfo;
    }

    const fixed = gitUp(`https://${url.slice(match[1].length + 3)}`);
    const port = /:(\d+)$/.exec(match[2].replace(/^.*@/, ""));
    fixed.port = port ? port[1] : "";
    fixed.host = fixed.resource + (fixed.port ? `:${fixed.port}` : "");
    fixed.protocols = urlInfo.protocols;
    fixed.protocol = urlInfo.protocol;
    fixed.href = urlInfo.href;
    return fixed;
}

/*!
 * buildToken
 * Builds OAuth token prefix (helper function)
 *
 * @name buildToken
 * @function
 * @param {GitUrl} obj The parsed Git url object.
 * @return {String} token prefix
 */
function buildToken(obj) {
    switch (obj.source) {
      case "bitbucket.org":
        return `x-token-auth:${obj.token}@`;
      default:
        return `${obj.token}@`
    }
}

function buildPath(obj) {
  switch(obj.source) {
    case "bitbucket-server":
      return `scm/${obj.full_name}`;
    default:
      // Note: Re-encode the repository and owner names for hosting services that allow whitespace characters
      const encoded_full_name = obj.full_name
        .split("/")
        .map(x => encodeURIComponent(x))
        .join("/");

      return encoded_full_name;
  }
}

function findLongestMatchingSubstring(string, array) {
    let longestMatch = "";

    array.forEach(item => {
        if (string.includes(item) && item.length > longestMatch.length) {
            longestMatch = item;
        }
    });

    return longestMatch;
}

module.exports = gitUrlParse;
