import { Injectable, isDevMode } from '@angular/core';
import { createRxDatabase, RxDatabase, addRxPlugin, RxCollection } from 'rxdb';
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';
import { wrappedValidateAjvStorage } from 'rxdb/plugins/validate-ajv';
import { quizAnswerSchema } from './database.schema';
import { LoggerService } from '@core/services/logger/logger.service';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';

interface QuizAnswer {
    id: string;
    questionId: string;
    selectedOption: number;
    timestamp: string;
}

interface DatabaseCollections {
    quizAnswers: RxCollection<QuizAnswer>;
}

type MyDatabase = RxDatabase<DatabaseCollections>;

@Injectable({
    providedIn: 'root',
})
export class DatabaseService {
    private database: MyDatabase | null = null;
    private readonly DB_NAME = 'pmd_online_db';

    constructor(private logger: LoggerService) {
        // Set up plugins immediately
        if (isDevMode()) {
            import('rxdb/plugins/dev-mode').then(module => {
                module.disableWarnings();
                addRxPlugin(module.RxDBDevModePlugin);
                console.log('Dev mode enabled', module);
            });
        }
        addRxPlugin(RxDBMigrationSchemaPlugin);
        this.initDatabase();
    }

    private async initDatabase() {
        try {
            this.database = await createRxDatabase<DatabaseCollections>({
                name: this.DB_NAME,
                storage: wrappedValidateAjvStorage({
                    storage: getRxStorageDexie(),
                }),
            });

            await this.database.addCollections({
                quizAnswers: {
                    schema: quizAnswerSchema,
                    migrationStrategies: {
                        // Add strategies when you increment schema version
                        1: oldDoc => {
                            this.logger.info(
                                'Migrating document from v0 to v1:',
                                oldDoc,
                            );
                            return oldDoc;
                        },
                    },
                    // Set to false to handle migrations manually
                    autoMigrate: false,
                },
            });

            // Check if migration is needed
            const collection = this.database.quizAnswers;
            const needsMigration = await collection.migrationNeeded();

            if (needsMigration) {
                this.logger.info(
                    'Database migration needed, starting migration...',
                );
                const migrationState = collection.getMigrationState();

                // Subscribe to migration progress
                migrationState.$.subscribe(
                    state => this.logger.info('Migration state:', state),
                    error => this.logger.error('Migration error:', error),
                    () => this.logger.info('Migration complete'),
                );

                // Start migration with a batch size of 10
                await collection.startMigration(10);
            } else {
                this.logger.info('No database migration needed');
            }

            this.logger.info('Database initialized successfully');
        } catch (error) {
            this.logger.error('Failed to initialize database:', error);
        }
    }

    // Utility method for development
    async clearDatabase() {
        if (!isDevMode()) {
            throw new Error('Cannot clear database in production');
        }
        if (this.database) {
            await this.database.remove();
            this.logger.info('Database cleared');
            await this.initDatabase();
        }
    }

    async logAllData() {
        if (!this.database) {
            throw new Error('Database not initialized');
        }
        const answers = await this.database.quizAnswers.find().exec();
        this.logger.info(
            'All quiz answers:',
            answers.map(doc => doc.toJSON()),
        );
    }

    async saveQuizAnswer(
        questionId: string,
        selectedOption: number,
    ): Promise<void> {
        if (!this.database) {
            throw new Error('Database not initialized');
        }

        try {
            await this.database.quizAnswers.insert({
                id: `${questionId}_${Date.now()}`,
                questionId,
                selectedOption,
                timestamp: new Date().toISOString(),
            });
        } catch (error) {
            this.logger.error('Failed to save quiz answer:', error);
            throw error;
        }
    }

    async getQuizAnswers() {
        if (!this.database) {
            throw new Error('Database not initialized');
        }

        return this.database.quizAnswers.find().exec();
    }

    subscribeToAnswers() {
        if (!this.database) {
            throw new Error('Database not initialized');
        }

        return this.database.quizAnswers.find().$;
    }
}
