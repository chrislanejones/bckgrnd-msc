<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Http\Controllers\NativeProjectController;
use Illuminate\Support\Facades\File;
use Tests\TestCase;

/** The desktop's export route, with the Save dialog answered by the test (Night 27). */
final class NativeExportTest extends TestCase
{
    private const ID = '3f0c1a52-7d1e-4c55-9a5b-0a1b2c3d4e5f';

    private string $dir;

    public static ?string $answer = null;

    /** @var list<array{string, string}> */
    public static array $asked = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->dir = sys_get_temp_dir().'/bckgrnd-native-'.bin2hex(random_bytes(6));
        mkdir($this->dir.'/app', 0700, true);
        $this->app->useStoragePath($this->dir);
        config(['nativephp-internal.running' => true, 'nativephp-internal.secret' => 'test']);
        self::$asked = [];
        $this->app->bind(NativeProjectController::class, fn () => new class extends NativeProjectController
        {
            protected function askWhereToExport(string $kind, string $name): ?string
            {
                NativeExportTest::$asked[] = [$kind, $name];

                return NativeExportTest::$answer;
            }
        });
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->dir);
        parent::tearDown();
    }

    private function part(int $offset, string $bytes, ?string $token = null)
    {
        return $this->call('POST', '/api/native/projects/export-part?id='.self::ID.'&offset='.$offset, server: [
            'CONTENT_TYPE' => 'application/octet-stream', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_BCKGRND_TOKEN' => $token ?? hash_hmac('sha256', 'bckgrnd-projects', 'test'),
        ], content: $bytes);
    }

    private function finish(int $size)
    {
        return $this->withHeader('X-Bckgrnd-Token', hash_hmac('sha256', 'bckgrnd-projects', 'test'))
            ->postJson('/api/native/projects/export', ['id' => self::ID, 'size' => $size, 'name' => 'Night drive-r3-stems.zip']);
    }

    public function test_stems_are_saved_where_the_person_chose(): void
    {
        self::$answer = $this->dir.'/chosen.zip';
        $zip = "PK\x03\x04".random_bytes(996);
        $this->part(0, substr($zip, 0, 600))->assertOk();
        $this->part(600, substr($zip, 600))->assertOk();
        $this->finish(1000)->assertOk()->assertJson(['path' => self::$answer]);
        $this->assertSame([['zip', 'Night drive-r3-stems.zip']], self::$asked);
        $this->assertSame($zip, file_get_contents(self::$answer));
        $this->assertSame(self::$answer, json_decode(file_get_contents($this->dir.'/app/last-export.json'), true)['path']);
        $this->assertSame([], glob($this->dir.'/app/exports/*'));
    }

    public function test_a_cancelled_dialog_saves_nothing_and_leaves_nothing(): void
    {
        self::$answer = null;
        $this->part(0, 'RIFF'."\0\0\0\0".'WAVE')->assertOk();
        $this->finish(12)->assertOk()->assertJson(['cancelled' => true]);
        $this->assertSame('wav', self::$asked[0][0]);
        $this->assertSame([], glob($this->dir.'/app/exports/*'));
        $this->assertFileDoesNotExist($this->dir.'/app/last-export.json');
    }

    private function native(string $action, array $body)
    {
        return $this->withHeader('X-Bckgrnd-Token', hash_hmac('sha256', 'bckgrnd-projects', 'test'))->postJson('/api/native/projects/'.$action, $body);
    }

    public function test_room_is_asked_for_and_an_abandoned_upload_can_be_taken_away(): void
    {
        $this->native('export-room', ['bytes' => 1])->assertOk();
        $this->native('export-room', ['bytes' => 1 << 60])->assertStatus(422);
        $this->assertStringContainsString('Not enough disk space', $this->native('export-room', ['bytes' => 1 << 60])->json('message'));
        $this->part(0, 'RIFF'."\0\0\0\0".'WAVE')->assertOk();
        $this->native('export-discard', ['id' => '../projects'])->assertStatus(422);
        $this->assertCount(1, glob($this->dir.'/app/exports/*'));
        $this->native('export-discard', ['id' => self::ID])->assertOk();
        $this->assertSame([], glob($this->dir.'/app/exports/*'));
    }

    public function test_a_saved_export_is_not_called_failed_over_its_bookkeeping(): void
    {
        self::$answer = $this->dir.'/chosen.wav';
        // Reveal Export's note can't be written: its place is a folder.
        mkdir($this->dir.'/app/last-export.json/x', 0700, true);
        $this->part(0, 'RIFF'."\0\0\0\0".'WAVE')->assertOk();
        $this->finish(12)->assertOk()->assertJson(['path' => self::$answer]);
        $this->assertSame(12, filesize(self::$answer));
    }

    public function test_what_is_not_an_export_never_reaches_the_dialog(): void
    {
        self::$answer = $this->dir.'/chosen.zip';
        $this->part(0, 'plain text, not audio')->assertOk();
        $this->finish(21)->assertStatus(422);
        $this->finish(21)->assertStatus(422);
        $this->assertSame([], self::$asked);
        $this->part(0, 'RIFF', 'wrong')->assertStatus(403);
    }
}
