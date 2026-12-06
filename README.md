# Boardllo Backend

Boardllo is a Trello clone that provides a robust backend to manage boards, lists, and cards. This README provides an overview of the backend features and setup instructions.

## Features

- **User Authentication**: Secure user authentication and authorization.
- **Board Management**: Create, update, delete, and retrieve boards.
- **List Management**: Manage lists within boards, including creating, updating, and deleting lists.
- **Card Management**: Handle cards within lists, including creating, updating, deleting, and moving cards between lists.
- **Activity Logs**: Track user activities and changes within boards.
- **Real-time Updates**: Real-time updates using WebSockets for a seamless user experience.

## Getting Started

### Prerequisites

- Node.js
- npm or yarn
- MongoDB

### Installation

1. Clone the repository:
    ```sh
    git clone https://github.com/yourusername/boardllo-backend.git
    ```
2. Navigate to the project directory:
    ```sh
    cd boardllo-backend
    ```
3. Install dependencies:
    ```sh
    npm install
    ```
4. Set up environment variables:
    Create a `.env` file in the root directory and add the following:
    ```env
    DB_URL=your_mongodb_uri
    DB_NAME=your_db_name
    SECRET=your_token_secret
    # Optional: comma-separated browser origins allowed to call the API and
    # open sockets. Not needed when the frontend is served by this server.
    # ALLOWED_ORIGINS=https://app.example.com,https://staging.example.com
    ```

### Running the Server

Start the development server:
```sh
npm run dev
```

### Running the Tests

```sh
npm test            # run once
npm run test:watch  # re-run on change
```

Tests use Vitest + Supertest against an in-memory MongoDB (`mongodb-memory-server`),
so they never touch the dev or production database. The first run downloads a MongoDB binary.

### Validation and Errors

Request bodies, queries and ids are validated with zod (`api/*/*.schema.js`) before
reaching a controller. Every error response is JSON: `{ err, details? }` —
400 for invalid input (with `details` listing each bad field), 401/403 for auth,
404 for unknown or malformed ids, and 500 (with no internals) for anything unexpected.

### API Endpoints

- **User Routes**
  - `POST /api/users/register` - Register a new user
  - `POST /api/users/login` - Login a user

- **Board Routes**
  - `GET /api/boards` - Get all boards
  - `POST /api/boards` - Create a new board
  - `GET /api/boards/:id` - Get a specific board
  - `PUT /api/boards/:id` - Update a board
  - `DELETE /api/boards/:id` - Delete a board

- **List Routes**
  - `POST /api/boards/:boardId/lists` - Create a new list in a board
  - `PUT /api/boards/:boardId/lists/:listId` - Update a list
  - `DELETE /api/boards/:boardId/lists/:listId` - Delete a list

- **Card Routes**
  - `POST /api/boards/:boardId/lists/:listId/cards` - Create a new card in a list
  - `PUT /api/boards/:boardId/lists/:listId/cards/:cardId` - Update a card
  - `DELETE /api/boards/:boardId/lists/:listId/cards/:cardId` - Delete a card

## Contributing

Contributions are welcome! Please read the [contributing guidelines](CONTRIBUTING.md) first.

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.

## Contact

For any inquiries, please contact [your-email@example.com](mailto:your-email@example.com).
