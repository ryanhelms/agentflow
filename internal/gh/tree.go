package gh

import (
	"context"
	"encoding/hex"
	"errors"
	"io/fs"
	"strings"
)

func validGitHubSHA(value string) bool {
	decoded, err := hex.DecodeString(value)
	return err == nil && len(decoded) == 20
}

// PathAbsentAtCommit verifies absence in the immutable Git tree. A contents
// API 404 alone can mean that a resource is inaccessible.
func (c *Client) PathAbsentAtCommit(ctx context.Context, repo, sha, path string) (bool, error) {
	var commit struct {
		SHA  string `json:"sha"`
		Tree struct {
			SHA string `json:"sha"`
		} `json:"tree"`
	}
	if !fs.ValidPath(path) || path == "." {
		return false, errors.New("invalid repository path for tree lookup")
	}
	if !validGitHubSHA(sha) {
		return false, errors.New("invalid commit revision for tree lookup")
	}
	if err := c.Do(ctx, "GET", "/repos/"+repo+"/git/commits/"+sha, nil, &commit); err != nil {
		return false, err
	}
	if commit.SHA != sha || !validGitHubSHA(commit.Tree.SHA) {
		return false, errors.New("github did not identify the exact commit tree")
	}
	treeSHA := commit.Tree.SHA
	parts := strings.Split(path, "/")
	for i, part := range parts {
		var tree struct {
			SHA       string `json:"sha"`
			Truncated *bool  `json:"truncated"`
			Entries   []struct {
				Path string `json:"path"`
				Type string `json:"type"`
				SHA  string `json:"sha"`
			} `json:"tree"`
		}
		if err := c.Do(ctx, "GET", "/repos/"+repo+"/git/trees/"+treeSHA, nil, &tree); err != nil {
			return false, err
		}
		if tree.SHA != treeSHA || tree.Truncated == nil || *tree.Truncated || tree.Entries == nil {
			return false, errors.New("github did not return the complete commit tree")
		}
		next := ""
		for _, entry := range tree.Entries {
			if entry.Path != part {
				continue
			}
			if i == len(parts)-1 {
				return false, nil
			}
			if entry.Type != "tree" || !validGitHubSHA(entry.SHA) {
				return false, errors.New("repository policy directory is not a Git tree")
			}
			next = entry.SHA
			break
		}
		if next == "" {
			return true, nil
		}
		treeSHA = next
	}
	return false, nil
}
