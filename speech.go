package main

import (
	"fmt"
	"regexp"
	"strings"
)

var vertexSpeechURLPattern = regexp.MustCompile(`^https://([^/]+)/v1beta1/projects/[a-zA-Z0-9][a-zA-Z0-9_-]*/locations/(global|us|eu)/publishers/google/models/([^/]+):generateContent$`)

// Check the host, location and model together before retrieving credentials.
func validVertexSpeechURL(raw string) bool {
	match := vertexSpeechURLPattern.FindStringSubmatch(raw)
	if match == nil || match[1] != vertexSpeechHost(match[2]) {
		return false
	}
	if match[2] == "global" {
		return match[3] == "gemini-3.5-transcribe-preview"
	}
	return match[3] == "gemini-transcribe-1"
}

func vertexSpeechHost(location string) string {
	switch location {
	case "", "global":
		return "aiplatform.googleapis.com"
	case "us", "eu":
		return "aiplatform." + location + ".rep.googleapis.com"
	default:
		return ""
	}
}

func (a *App) VertexSpeechHTTPRequest(request ExternalHTTPRequest) (*ExternalHTTPResponse, error) {
	return vertexSpeechHTTPRequest(request, a.vertexOAuthAccessToken, func(r ExternalHTTPRequest) (*ExternalHTTPResponse, error) {
		return a.doExternalHTTPRequest(r, false)
	})
}

func vertexSpeechHTTPRequest(request ExternalHTTPRequest, accessToken func() (string, error), send func(ExternalHTTPRequest) (*ExternalHTTPResponse, error)) (*ExternalHTTPResponse, error) {
	if !validVertexSpeechURL(request.URL) || request.Method != "POST" {
		return nil, fmt.Errorf("invalid Vertex AI speech endpoint or method")
	}
	token, err := accessToken()
	if err != nil {
		// OAuth errors can include remote responses; do not expose those to the UI.
		return nil, fmt.Errorf("Vertex AIの認証を取得できません。AI設定でGoogleに再接続してください。")
	}
	if strings.TrimSpace(token) == "" {
		return nil, fmt.Errorf("Vertex AIのGoogleログインが必要です。")
	}
	request.Headers = map[string]string{"Content-Type": "application/json", "Authorization": "Bearer " + token}
	return send(request)
}
