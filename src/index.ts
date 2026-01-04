#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";

const execFileAsync = promisify(execFile);

const server = new McpServer({
  name: "ffmpeg-mcp",
  version: "1.0.0",
});

// Helper function to run ffmpeg commands
async function runFFmpeg(args: string[]): Promise<{ stdout: string; stderr: string }> {
  try {
    const result = await execFileAsync("ffmpeg", args);
    return result;
  } catch (error: unknown) {
    const execError = error as { stderr?: string; message?: string };
    // FFmpeg outputs to stderr even on success
    if (execError.stderr) {
      return { stdout: "", stderr: execError.stderr };
    }
    throw error;
  }
}

// Helper function to run ffprobe commands
async function runFFprobe(args: string[]): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync("ffprobe", args);
}

// Get audio/video file information
server.tool(
  "get_media_info",
  "Get detailed information about an audio or video file",
  {
    input_path: z.string().describe("Path to the input media file"),
  },
  async ({ input_path }) => {
    try {
      const { stdout } = await runFFprobe([
        "-v", "quiet",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        input_path,
      ]);
      const info = JSON.parse(stdout);
      return {
        content: [{ type: "text", text: JSON.stringify(info, null, 2) }],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error: ${error}` }],
        isError: true,
      };
    }
  }
);

// Extract audio from video
server.tool(
  "extract_audio",
  "Extract audio track from a video file",
  {
    input_path: z.string().describe("Path to the input video file"),
    output_path: z.string().describe("Path for the output audio file (e.g., output.mp3, output.wav)"),
    audio_codec: z.string().optional().describe("Audio codec (e.g., mp3, aac, pcm_s16le). If not specified, determined by output extension"),
    bitrate: z.string().optional().describe("Audio bitrate (e.g., 192k, 320k)"),
  },
  async ({ input_path, output_path, audio_codec, bitrate }) => {
    try {
      const args = ["-i", input_path, "-vn"];

      if (audio_codec) {
        args.push("-acodec", audio_codec);
      }
      if (bitrate) {
        args.push("-ab", bitrate);
      }
      args.push("-y", output_path);

      await runFFmpeg(args);
      return {
        content: [{ type: "text", text: `Audio extracted successfully to: ${output_path}` }],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error: ${error}` }],
        isError: true,
      };
    }
  }
);

// Convert audio format
server.tool(
  "convert_audio",
  "Convert audio file to a different format",
  {
    input_path: z.string().describe("Path to the input audio file"),
    output_path: z.string().describe("Path for the output audio file"),
    audio_codec: z.string().optional().describe("Audio codec (e.g., mp3, aac, flac, pcm_s16le)"),
    bitrate: z.string().optional().describe("Audio bitrate (e.g., 128k, 192k, 320k)"),
    sample_rate: z.number().optional().describe("Sample rate in Hz (e.g., 44100, 48000)"),
    channels: z.number().optional().describe("Number of audio channels (1 for mono, 2 for stereo)"),
  },
  async ({ input_path, output_path, audio_codec, bitrate, sample_rate, channels }) => {
    try {
      const args = ["-i", input_path];

      if (audio_codec) {
        args.push("-acodec", audio_codec);
      }
      if (bitrate) {
        args.push("-ab", bitrate);
      }
      if (sample_rate) {
        args.push("-ar", sample_rate.toString());
      }
      if (channels) {
        args.push("-ac", channels.toString());
      }
      args.push("-y", output_path);

      await runFFmpeg(args);
      return {
        content: [{ type: "text", text: `Audio converted successfully to: ${output_path}` }],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error: ${error}` }],
        isError: true,
      };
    }
  }
);

// Merge/concatenate audio files
server.tool(
  "merge_audio",
  "Merge multiple audio files into one",
  {
    input_paths: z.array(z.string()).describe("Array of paths to input audio files"),
    output_path: z.string().describe("Path for the output merged audio file"),
  },
  async ({ input_paths, output_path }) => {
    try {
      // Create filter complex for concatenation
      const filterInputs = input_paths.map((_, i) => `[${i}:a]`).join("");
      const filterComplex = `${filterInputs}concat=n=${input_paths.length}:v=0:a=1[out]`;

      const args: string[] = [];
      for (const inputPath of input_paths) {
        args.push("-i", inputPath);
      }
      args.push(
        "-filter_complex", filterComplex,
        "-map", "[out]",
        "-y", output_path
      );

      await runFFmpeg(args);
      return {
        content: [{ type: "text", text: `Audio files merged successfully to: ${output_path}` }],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error: ${error}` }],
        isError: true,
      };
    }
  }
);

// Trim/cut audio
server.tool(
  "trim_audio",
  "Trim audio file to a specific time range",
  {
    input_path: z.string().describe("Path to the input audio file"),
    output_path: z.string().describe("Path for the output trimmed audio file"),
    start_time: z.string().describe("Start time (format: HH:MM:SS or seconds, e.g., '00:01:30' or '90')"),
    duration: z.string().optional().describe("Duration to extract (format: HH:MM:SS or seconds)"),
    end_time: z.string().optional().describe("End time (format: HH:MM:SS or seconds). Used if duration is not specified"),
  },
  async ({ input_path, output_path, start_time, duration, end_time }) => {
    try {
      const args = ["-i", input_path, "-ss", start_time];

      if (duration) {
        args.push("-t", duration);
      } else if (end_time) {
        args.push("-to", end_time);
      }
      args.push("-acodec", "copy", "-y", output_path);

      await runFFmpeg(args);
      return {
        content: [{ type: "text", text: `Audio trimmed successfully to: ${output_path}` }],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error: ${error}` }],
        isError: true,
      };
    }
  }
);

// Adjust audio volume
server.tool(
  "adjust_volume",
  "Adjust the volume of an audio file",
  {
    input_path: z.string().describe("Path to the input audio file"),
    output_path: z.string().describe("Path for the output audio file"),
    volume: z.string().describe("Volume adjustment (e.g., '0.5' for 50%, '2.0' for 200%, '10dB' for +10dB, '-5dB' for -5dB)"),
  },
  async ({ input_path, output_path, volume }) => {
    try {
      const args = [
        "-i", input_path,
        "-af", `volume=${volume}`,
        "-y", output_path,
      ];

      await runFFmpeg(args);
      return {
        content: [{ type: "text", text: `Volume adjusted successfully. Output: ${output_path}` }],
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error: ${error}` }],
        isError: true,
      };
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("ffmpeg-mcp server running on stdio");
}

main().catch(console.error);
