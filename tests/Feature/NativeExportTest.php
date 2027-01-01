<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Http\Controllers\NativeProjectController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\File;
use Tests\TestCase;

/** The desktop's WAV export: one request, copied to the chosen file without being held in memory. */
final class NativeExportTest extends TestCase
{
    private string $dir;

    public static ?string $answer = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->dir = sys_get_temp_dir().'/bckgrnd-native-'.bin2hex(random_bytes(6));
        mkdir($this->dir.'/app', 0700, true);
        $this->app->useStoragePath($this->dir);
        config(['nativephp-internal.running' => true, 'nativephp-internal.secret' => 'test']);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->dir);
        parent::tearDown();
    }

    /** @param resource $body */
    private function export($body, int $size)
    {
        $request = new Request(server: [
            'REQUEST_METHOD' => 'POST', 'CONTENT_TYPE' => 'application/octet-stream', 'HTTP_CONTENT_LENGTH' => (string) $size,
            'HTTP_X_BCKGRND_TOKEN' => hash_hmac('sha256', 'bckgrnd-projects', 'test'),
        ], content: $body);

        return (new class extends NativeProjectController
        {
            protected function askWhereToExport(): ?string
            {
                return NativeExportTest::$answer;
            }
        })->handle($request, 'export');
    }

    /** @return resource */
    private function body(string $head, int $bytes)
    {
        $file = tmpfile();
        fwrite($file, $head);
        for ($left = $bytes - strlen($head); $left > 0; $left -= 1 << 20) fwrite($file, random_bytes(min($left, 1 << 20)));
        rewind($file);

        return $file;
    }

    public function test_a_long_export_is_saved_whole_without_being_held_in_memory(): void
    {
        $size = 64 * 1024 * 1024 + 4;
        $body = $this->body('RIFF0000WAVE', $size);
        self::$answer = $this->dir.'/mine.wav';
        memory_reset_peak_usage();
        $before = memory_get_usage();
        $response = $this->export($body, $size);
        $this->assertLessThan(8 * 1024 * 1024, memory_get_peak_usage() - $before);
        $this->assertSame(['path' => self::$answer], $response->getData(true));
        rewind($body);
        $hash = hash_init('sha256');
        hash_update_stream($hash, $body);
        $this->assertSame(hash_final($hash), hash_file('sha256', self::$answer));
    }

    public function test_an_export_that_arrives_short_keeps_the_file_that_was_there(): void
    {
        self::$answer = $this->dir.'/mine.wav';
        file_put_contents(self::$answer, 'an older export');
        $response = $this->export($this->body('RIFF0000WAVE', 1000), 1001);
        $this->assertSame(422, $response->getStatusCode());
        $this->assertSame('an older export', file_get_contents(self::$answer));
        $this->assertSame(['.', '..', 'app', 'mine.wav'], scandir($this->dir), 'no temporary file is left');
    }

    public function test_cancelling_writes_nothing_and_other_files_are_refused(): void
    {
        self::$answer = null;
        $this->assertSame(['cancelled' => true], $this->export($this->body('RIFF0000WAVE', 1000), 1000)->getData(true));
        self::$answer = $this->dir.'/mine.wav';
        $this->assertSame(422, $this->export($this->body('PK000000WAVE', 1000), 1000)->getStatusCode());
        $this->assertFileDoesNotExist(self::$answer);
    }
}
